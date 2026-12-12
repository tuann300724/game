"""Mua bán nhanh với NPC: mua hạt giống và thuốc, bán cá và nông sản. Phải đứng gần cửa tiệm."""
from __future__ import annotations

import math
from collections.abc import Callable
from typing import Any

from sqlalchemy.orm import Session

from app.models import Character, User
from app.services import gear_service
from app.services.errors import GameError
from app.services.game_data import ShopDef, get_game_data
from app.services.interaction import begin_action
from app.services.inventory_service import add_item, change_coins, remove_item
from app.services.progress_service import record
from app.services.progression import get_skills
from app.services.rate_limit import rate_limiter
from app.services.stock_service import take_stock, unit_price

MAX_QTY_PER_ORDER = 99


def nearby_shop(character: Character, predicate: Callable[[ShopDef], bool] | None = None) -> ShopDef | None:
    """Tiệm có cửa trong tầm, trên bản đồ nhân vật đang đứng."""
    data = get_game_data()
    world = data.map(character.map_id) or data.home
    for shop in data.shops.shops:
        if predicate and not predicate(shop):
            continue
        door = world.building_door(shop.building)
        if door and math.hypot(character.pos_x - door[0], character.pos_y - door[1]) <= data.shops.interact_reach_px:
            return shop
    return None


def require_shop_nearby(character: Character, predicate: Callable[[ShopDef], bool] | None = None) -> ShopDef:
    shop = nearby_shop(character, predicate)
    if shop is None:
        raise GameError("NOT_NEAR_SHOP", "Hãy đứng trước cửa tiệm để giao dịch.", 409)
    return shop


def get_shop(shop_id: str) -> ShopDef:
    for shop in get_game_data().shops.shops:
        if shop.id == shop_id:
            return shop
    raise GameError("UNKNOWN_SHOP", "Cửa hàng không tồn tại.", 404)


def _check_qty(qty: int) -> None:
    if not 1 <= qty <= MAX_QTY_PER_ORDER:
        raise GameError("INVALID_QUANTITY", f"Số lượng mỗi lần từ 1 đến {MAX_QTY_PER_ORDER}.", 422)


def locked_reason(db: Session, character: Character, item_code: str) -> str | None:
    """Lý do chưa mua được vì thiếu kỹ năng (hạt giống, mồi câu)."""
    data = get_game_data()
    item = data.items.get(item_code)
    if item is None or item.category not in ("seed", "bait"):
        return None
    if item.category == "bait":
        bait = data.fish.baits_by_id()[item.ref_id]
        if get_skills(db, character.id)["fishing"].level >= bait.required_fishing_level:
            return None
        return f"Cần kỹ năng Câu cá cấp {bait.required_fishing_level} để mua {bait.name}."
    crop = data.crops.crop_by_id()[item.ref_id]
    if get_skills(db, character.id)["farming"].level >= crop.min_farming_level:
        return None
    return f"Cần kỹ năng Làm nông cấp {crop.min_farming_level} để mua hạt {crop.name}."


def buy(db: Session, user: User, x: float, y: float, shop_id: str, item_code: str, qty: int,
        deliver: bool = False) -> dict[str, Any]:
    from app.services import storage_service

    _check_qty(qty)
    data = get_game_data()
    shop = get_shop(shop_id)
    item = data.items.get(item_code)
    entry = shop.entry(item_code)
    if item is None or not (
        entry or (item.category == "medicine" and shop.sells_medicine) or (item.category == "bait" and shop.sells_rods)
    ):
        raise GameError("NOT_FOR_SALE", "Tiệm này không bán món đó.", 409)
    if item.category == "medicine":
        rate_limiter.hit("medicine", f"u{user.id}")
    ctx = begin_action(db, user, x, y, cooldown="shop", map_id=data.shop_map(shop))
    character = ctx.character
    if nearby_shop(character, lambda s: s.id == shop.id) is None:
        raise GameError("NOT_NEAR_SHOP", f"Hãy đứng trước cửa {shop.name} để mua.", 409)
    if reason := locked_reason(db, character, item_code):
        raise GameError("SKILL_TOO_LOW", reason, 409)
    total = (unit_price(shop, entry, ctx.now)[0] if entry else item.buy_price) * qty
    if entry:
        take_stock(db, shop, entry, qty, ctx.now)
    if deliver:
        total += storage_service.delivery_fee({item_code: qty})
    change_coins(db, character, -total, "shop_buy", ref=f"{item_code}x{qty}")
    inventory = []
    if deliver:
        storage_service.deliver(db, character, {item_code: qty})
    else:
        inventory = [{"item_code": item_code, "quantity": add_item(db, character.id, item_code, qty)}]
        if item.category == "bait":
            gear_service.settle_bait(db, character)
    db.commit()
    return {
        "message": f"Đã mua {qty} {item.name}, hết {total} xu." + (" Hàng đã về kho ở nhà." if deliver else ""),
        "inventory": inventory,
    }


def sell(db: Session, user: User, x: float, y: float, shop_id: str, items: dict[str, int]) -> dict[str, Any]:
    """Bán một hay nhiều loại trong một lần: thiếu món nào thì không bán gì cả."""
    data = get_game_data()
    shop = get_shop(shop_id)
    if any(code not in data.items or data.items[code].category not in shop.buys_categories for code in items):
        raise GameError("NOT_BUYING", f"{shop.name} không thu mua món này.", 409)
    ctx = begin_action(db, user, x, y, cooldown="shop", map_id=data.shop_map(shop))
    character = ctx.character
    if nearby_shop(character, lambda s: s.id == shop.id) is None:
        raise GameError("NOT_NEAR_SHOP", f"Hãy đứng trước cửa {shop.name} để bán.", 409)
    inventory, notices, total = [], [], 0
    for code, qty in items.items():
        item = data.items[code]
        inventory.append({"item_code": code, "quantity": remove_item(db, character.id, code, qty)})
        change_coins(db, character, item.sell_price * qty, "shop_sell", ref=f"{code}x{qty}")
        notices += record(db, character.id, "item_sold", qty, tags={"category": item.category, "item": code})
        total += item.sell_price * qty
    notices += record(db, character.id, "coins_earned", total)
    db.commit()
    what = f"{qty} {item.name}" if len(items) == 1 else f"{sum(items.values())} món ({len(items)} loại)"
    return {
        "message": f"Đã bán {what}, nhận {total} xu.",
        "inventory": inventory,
        "notifications": notices,
    }
