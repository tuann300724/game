"""Cửa hàng NPC: mua hạt giống, bán cá và nông sản. Phải đứng gần cửa tiệm."""
from __future__ import annotations

import math
from collections.abc import Callable
from typing import Any

from sqlalchemy.orm import Session

from app.models import Character, User
from app.services.errors import GameError
from app.services.game_data import HUB_MAP, ShopDef, get_game_data
from app.services.interaction import begin_action
from app.services.inventory_service import add_item, change_coins, remove_item
from app.services.progress_service import record
from app.services.progression import get_skills

MAX_QTY_PER_ORDER = 99


def nearby_shop(character: Character, predicate: Callable[[ShopDef], bool] | None = None) -> ShopDef | None:
    data = get_game_data()
    for shop in data.shops.shops:
        if predicate and not predicate(shop):
            continue
        door = data.world.building_door(shop.building)
        if door and math.hypot(character.pos_x - door[0], character.pos_y - door[1]) <= data.shops.interact_reach_px:
            return shop
    return None


def require_shop_nearby(character: Character, predicate: Callable[[ShopDef], bool] | None = None) -> ShopDef:
    shop = nearby_shop(character, predicate)
    if shop is None:
        raise GameError("NOT_NEAR_SHOP", "Hãy đứng trước cửa tiệm để giao dịch.", 409)
    return shop


def _get_shop(shop_id: str) -> ShopDef:
    for shop in get_game_data().shops.shops:
        if shop.id == shop_id:
            return shop
    raise GameError("UNKNOWN_SHOP", "Cửa hàng không tồn tại.", 404)


def _check_qty(qty: int) -> None:
    if not 1 <= qty <= MAX_QTY_PER_ORDER:
        raise GameError("INVALID_QUANTITY", f"Số lượng mỗi lần từ 1 đến {MAX_QTY_PER_ORDER}.", 422)


def buy(db: Session, user: User, x: float, y: float, shop_id: str, item_code: str, qty: int) -> dict[str, Any]:
    _check_qty(qty)
    data = get_game_data()
    shop = _get_shop(shop_id)
    item = data.items.get(item_code)
    if item is None or item.buy_price is None or not (shop.sells_seeds and item.category == "seed"):
        raise GameError("NOT_FOR_SALE", "Tiệm này không bán món đó.", 409)
    ctx = begin_action(db, user, x, y, cooldown="shop", map_id=HUB_MAP)
    character = ctx.character
    if nearby_shop(character, lambda s: s.id == shop.id) is None:
        raise GameError("NOT_NEAR_SHOP", f"Hãy đứng trước cửa {shop.name} để mua.", 409)
    crop = data.crops.crop_by_id()[item.ref_id]
    if get_skills(db, character.id)["farming"].level < crop.min_farming_level:
        raise GameError("SKILL_TOO_LOW", f"Cần kỹ năng Làm nông cấp {crop.min_farming_level} để mua hạt {crop.name}.", 409)
    total = item.buy_price * qty
    change_coins(db, character, -total, "shop_buy", ref=f"{item_code}x{qty}")
    quantity = add_item(db, character.id, item_code, qty)
    db.commit()
    return {
        "message": f"Đã mua {qty} {item.name} với giá {total} xu.",
        "inventory": [{"item_code": item_code, "quantity": quantity}],
    }


def sell(db: Session, user: User, x: float, y: float, shop_id: str, item_code: str, qty: int) -> dict[str, Any]:
    _check_qty(qty)
    data = get_game_data()
    shop = _get_shop(shop_id)
    item = data.items.get(item_code)
    if item is None or item.category not in shop.buys_categories:
        raise GameError("NOT_BUYING", f"{shop.name} không thu mua món này.", 409)
    ctx = begin_action(db, user, x, y, cooldown="shop", map_id=HUB_MAP)
    character = ctx.character
    if nearby_shop(character, lambda s: s.id == shop.id) is None:
        raise GameError("NOT_NEAR_SHOP", f"Hãy đứng trước cửa {shop.name} để bán.", 409)
    remaining = remove_item(db, character.id, item_code, qty)
    total = item.sell_price * qty
    change_coins(db, character, total, "shop_sell", ref=f"{item_code}x{qty}")
    notices = record(db, character.id, "item_sold", qty, tags={"category": item.category, "item": item_code})
    notices += record(db, character.id, "coins_earned", total)
    db.commit()
    return {
        "message": f"Đã bán {qty} {item.name}, nhận {total} xu.",
        "inventory": [{"item_code": item_code, "quantity": remaining}],
        "notifications": notices,
    }
