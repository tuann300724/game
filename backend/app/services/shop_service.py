"""Mua bán nhanh với NPC: mua hạt giống và thuốc, bán cá và nông sản. Phải đứng gần cửa tiệm."""
from __future__ import annotations

import math
from collections.abc import Callable
from typing import Any

from sqlalchemy.orm import Session

from app.models import Character, User
from app.services import catch_service, clock, gear_service
from app.services.errors import GameError
from app.services.game_data import CatalogEntry, ShopDef, get_game_data
from app.services.interaction import begin_action
from app.services.inventory_service import add_item, change_coins, lock_character, remove_item
from app.services.progress_service import record
from app.services.progression import get_skills
from app.services.rate_limit import rate_limiter
from app.services.stock_service import buy_mult, item_name, on_shelf, take_stock, unit_price, wanted_today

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
    return f"Cần Trồng cây & hoa cấp {crop.min_farming_level} để mua hạt {crop.name}."


def buy(db: Session, user: User, x: float, y: float, shop_id: str, item_code: str, qty: int,
        deliver: bool = False) -> dict[str, Any]:
    from app.services import storage_service

    _check_qty(qty)
    data = get_game_data()
    shop = get_shop(shop_id)
    item = data.items.get(item_code)
    entry = shop.entry(item_code)
    if entry and item_code in data.wear:
        return _buy_wear(db, user, x, y, shop, entry)
    if item is None or not (entry or (item.category == "medicine" and shop.sells_medicine)):
        raise GameError("NOT_FOR_SALE", "Tiệm này không bán món đó.", 409)
    if item.category == "medicine":
        rate_limiter.hit("medicine", f"u{user.id}")
    ctx = begin_action(db, user, x, y, cooldown="shop", map_id=data.shop_map(shop))
    character = ctx.character
    if nearby_shop(character, lambda s: s.id == shop.id) is None:
        raise GameError("NOT_NEAR_SHOP", f"Hãy đứng trước cửa {shop.name} để mua.", 409)
    if reason := locked_reason(db, character, item_code):
        raise GameError("SKILL_TOO_LOW", reason, 409)
    if entry and entry not in on_shelf(shop, ctx.now):
        raise GameError("NOT_ON_SHELF", f"Hôm nay {shop.name} không bày {item.name}.", 409)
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


def _buy_wear(db: Session, user: User, x: float, y: float, shop: ShopDef, entry: CatalogEntry) -> dict[str, Any]:
    """Đồ mặc bán kèm ở tiệm đồ câu (áo phao): mua một cái, vào thẳng tủ đồ."""
    from app.services import wardrobe_service

    ctx = begin_action(db, user, x, y, cooldown="shop", map_id=get_game_data().shop_map(shop))
    character = ctx.character
    if nearby_shop(character, lambda s: s.id == shop.id) is None:
        raise GameError("NOT_NEAR_SHOP", f"Hãy đứng trước cửa {shop.name} để mua.", 409)
    lock_character(db, character.id)
    db.refresh(character, ["coins"])
    if entry.code in wardrobe_service.owned_codes(db, character.id):
        raise GameError("ALREADY_OWNED", "Món này đã có trong tủ đồ của bạn.", 409)
    price = unit_price(shop, entry, ctx.now)[0]
    take_stock(db, shop, entry, 1, ctx.now)
    change_coins(db, character, -price, "shop_buy", ref=entry.code)
    wardrobe_service.grant(db, character.id, entry.code)
    db.commit()
    return {"message": f"Đã mua {item_name(entry.code)}, hết {price} xu. Về nhà mở tủ đồ để mặc nhé.", "inventory": []}


def shelf(db: Session, user: User, shop_id: str) -> dict[str, Any]:
    """Bảng đồ câu của tiệm hôm nay: món đang bày, giá, hàng còn lại, hệ số thu mua từng loại cá đang có."""
    from app.services.character_service import get_character
    from app.services.inventory_service import contents_of
    from app.services.stock_service import remaining, sold_today

    data, shop, now = get_game_data(), get_shop(shop_id), clock.utcnow()
    character = get_character(db, user)
    sold = sold_today(db, shop, now)
    wanted = wanted_today(shop, now)
    codes = [c for c in contents_of(db, character.id) if c in data.items and data.items[c].category in shop.buys_categories]
    return {
        "shop": {"id": shop.id, "name": shop.name, "sells_rods": shop.sells_rods, "repairs_rods": shop.repairs_rods},
        "items": [{"code": e.code, "category": e.category, "price": unit_price(shop, e, now)[0], "stock": remaining(e, sold), "rotating": e.rotating}
                  for e in on_shelf(shop, now)] if shop.sells_rods else [],
        "buy_mult": {c: buy_mult(shop, c, now) for c in codes if not wanted or data.items[c].ref_id in wanted},
        "wanted": [{"id": i, "name": data.fish.fish_by_id()[i].name} for i in wanted],
        "min_freshness": shop.wanted.min_freshness if shop.wanted else 0,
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
    wanted, fish = wanted_today(shop, ctx.now), catch_service.units(db, character.id)
    inventory, notices, total = [], [], 0
    for code, qty in items.items():
        item = data.items[code]
        if wanted and item.ref_id not in wanted:
            raise GameError("NOT_WANTED", f"Hôm nay {shop.name} không cần {item.name}.", 409, details={"code": code})
        inventory.append({"item_code": code, "quantity": remove_item(db, character.id, code, qty)})
        # remove_item lấy con kém tươi nhất trước, đúng thứ tự của units
        sold = fish.get(code, [])[:max(0, qty)]
        # Cá lấy từ tủ ở nhà không còn dòng riêng: không biết câu lúc nào nên bếp cũng không nhận
        if shop.wanted and (len(sold) < qty or any(u["freshness"] < shop.wanted.min_freshness for u in sold)):
            raise GameError("NOT_FRESH", f"{shop.name} chỉ nhận cá còn tươi. {item.name} của bạn ươn mất rồi.", 409, details={"code": code})
        mult = buy_mult(shop, code, ctx.now)
        paid = sum(catch_service.rounded(v * mult) for v in (*(u["value"] for u in sold), *[item.sell_price] * (qty - len(sold))))
        change_coins(db, character, paid, "shop_sell", ref=f"{code}x{qty}"[:64])
        notices += record(db, character.id, "item_sold", qty, tags={"category": item.category, "item": code})
        total += paid
    notices += record(db, character.id, "coins_earned", total)
    db.commit()
    what = f"{qty} {item.name}" if len(items) == 1 else f"{sum(items.values())} món ({len(items)} loại)"
    return {
        "message": f"Đã bán {what}, nhận {total} xu.",
        "inventory": inventory,
        "notifications": notices,
    }
