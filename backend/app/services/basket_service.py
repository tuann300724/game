"""Khung cửa hàng chung: xem kệ, thử đồ, giỏ mua sắm và thanh toán.

Giỏ là phiên trên server: giá chốt lúc bỏ món vào giỏ, có hạn, bị hủy khi rời tiệm.
Thanh toán trừ xu, trừ kho và giao hàng trong một transaction: lỗi ở đâu thì không có gì thay đổi.
"""
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models import Character, ShoppingBasket, User
from app.services import clock, storage_service, vitals_service, wardrobe_service
from app.services.character_service import get_character
from app.services.environment import season_at
from app.services.errors import GameError
from app.services.game_data import DYE_PREFIX, ShopDef, get_game_data
from app.services.interaction import ActionContext, begin_action
from app.services.inventory_service import add_item, change_coins, lock_character
from app.services.shop_service import get_shop, locked_reason, nearby_shop
from app.services.stock_service import base_price, item_name, on_shelf, remaining, sold_today, take_stock, unit_price


def _catalog_shop(shop_id: str) -> ShopDef:
    shop = get_shop(shop_id)
    if not shop.catalog or shop.sells_rods:  # tiệm đồ câu có bảng riêng, mua từng món
        raise GameError("NO_CATALOG", f"{shop.name} chưa bán hàng theo giỏ.", 409)
    return shop


def _enter(db: Session, user: User, shop: ShopDef, x: float, y: float) -> ActionContext:
    """Phải đang ở trong tiệm. Khóa hàng nhân vật tới khi commit để các thao tác giỏ chạy lần lượt."""
    from app.websocket.hub import hub

    ctx = begin_action(db, user, x, y, cooldown=None, map_id=get_game_data().shop_map(shop))
    character = ctx.character
    peer = hub.peers.get(character.id)
    if nearby_shop(character, lambda s: s.id == shop.id) is None or (peer and peer.shop != shop.building):
        raise GameError("NOT_IN_SHOP", f"Hãy vào {shop.name} để mua sắm.", 409)
    lock_character(db, character.id)
    db.refresh(character)
    return ctx


def _basket(db: Session, character_id: int) -> ShoppingBasket | None:
    return db.scalar(select(ShoppingBasket).where(ShoppingBasket.character_id == character_id)
                     .execution_options(populate_existing=True))


def _count(basket: ShoppingBasket) -> int:
    return sum(i["qty"] for i in basket.items.values())


def _held(basket: ShoppingBasket) -> str | None:
    """Giỏ cầm trên tay. Ở salon là chọn dịch vụ làm tóc nên không cầm gì."""
    shops = get_game_data().shops
    if any(s.id == basket.shop_id and s.salon for s in shops.shops):
        return None
    return shops.basket.held(_count(basket))


def held_state(db: Session, character_id: int) -> tuple[str | None, datetime | None]:
    """Vật đang cầm trên tay (theo số món trong giỏ còn hạn) và lúc giỏ hết hạn."""
    basket = _basket(db, character_id)
    if basket is None or basket.expires_at <= clock.utcnow():
        return None, None
    return _held(basket), basket.expires_at


def _sync_held(db: Session, character_id: int) -> None:
    from app.websocket.hub import hub

    hub.set_held(character_id, *held_state(db, character_id))


def discard(db: Session, character_id: int, before: datetime | None = None) -> None:
    """Bỏ giỏ, chưa commit. before: chỉ bỏ giỏ tạo trước thời điểm này."""
    query = delete(ShoppingBasket).where(ShoppingBasket.character_id == character_id)
    if before is not None:
        query = query.where(ShoppingBasket.created_at <= before)
    db.execute(query, execution_options={"synchronize_session": False})


def _goods(items: dict[str, Any]) -> dict[str, int]:
    """Phần hàng vào túi/kho (đồ mặc luôn vào tủ đồ nên không tính khối lượng)."""
    return {c: i["qty"] for c, i in items.items() if c in get_game_data().items}


def _basket_out(basket: ShoppingBasket | None) -> dict[str, Any] | None:
    if basket is None:
        return None
    goods = _goods(basket.items)
    return {
        "shop_id": basket.shop_id,
        "items": [{"code": c, "name": item_name(c), "quantity": i["qty"], "price": i["price"]} for c, i in basket.items.items()],
        "count": _count(basket),
        "total": sum(i["qty"] * i["price"] for i in basket.items.values()),
        "held": _held(basket),
        "expires_at": basket.expires_at.isoformat() + "Z",
        "weight": get_game_data().carry.measure(goods)[0],
        "delivery_fee": storage_service.delivery_fee(goods) if goods else None,
    }


def list_shops(now: datetime) -> list[dict[str, Any]]:
    """Mọi cửa tiệm trên các bản đồ và chương trình giảm giá đang chạy."""
    data = get_game_data()
    season = season_at(now, data.environment).id
    return [{
        "id": s.id, "name": s.name, "map": data.shop_map(s), "building": s.building, "fitting_room": s.fitting_room, "salon": s.salon,
        "sells_medicine": s.sells_medicine, "items_today": len(on_shelf(s, now)),
        "discounts": [{"name": d.name, "percent": d.percent} for d in s.discounts if d.season == season],
    } for s in data.shops.shops]


def advice(shop: ShopDef, owned: set[str], now: datetime) -> dict[str, Any] | None:
    """Món hợp thời tiết nhất trên kệ để người bán nhắc khách (bỏ qua món khách đã có)."""
    data = get_game_data()
    if not shop.fitting_room or shop.salon:
        return None
    weather = vitals_service.air_at(now).weather
    temp = round(vitals_service.outdoor_temperature(now, data.shop_map(shop)))
    if weather in ("rain", "snow"):
        key, why = "waterproof", "Trời đang mưa" if weather == "rain" else "Tuyết đang rơi"
    elif temp < data.climate.body.comfort_low:
        key, why = "insulation", "Ngoài trời lạnh"
    elif temp >= 27:
        key, why = "breathability", "Hôm nay nóng"
    else:
        return None
    sold = [e.code for e in on_shelf(shop, now) if e.code in data.wear and e.code not in owned]
    best = max(sold, key=lambda c: getattr(data.wear[c], key), default=None)
    if best is None or not getattr(data.wear[best], key):
        return None
    return {"code": best, "text": f"{why}, {temp}°C đó! {item_name(best)} bên mình hợp lắm, bạn thử nhé."}


def view(db: Session, user: User, shop_id: str) -> dict[str, Any]:
    """Kệ hàng với giá hôm nay, tồn kho, món đã có và giỏ hiện tại."""
    shop, now = _catalog_shop(shop_id), clock.utcnow()
    character = get_character(db, user)
    owned, sold = wardrobe_service.owned_codes(db, character.id), sold_today(db, shop, now)
    items = []
    for e in on_shelf(shop, now):
        price, discount = unit_price(shop, e, now)
        items.append({
            "code": e.code, "name": item_name(e.code), "category": e.category, "price": price, "base_price": base_price(e),
            "discount": {"name": discount.name, "percent": discount.percent} if discount else None,
            "stock": remaining(e, sold), "owned": e.code in owned, "locked": locked_reason(db, character, e.code),
        })
    basket = _basket(db, character.id)
    if basket and (basket.expires_at <= now or basket.shop_id != shop.id):
        basket = None
    return {
        "shop": {"id": shop.id, "name": shop.name, "fitting_room": shop.fitting_room, "salon": shop.salon,
                 "categories": [c.model_dump() for c in shop.categories]},
        "items": items,
        "owned": sorted(owned),
        "basket": _basket_out(basket),
        "max_items": get_game_data().shops.basket.max_items,
        "advice": advice(shop, owned, now),
    }


def set_item(db: Session, user: User, shop_id: str, x: float, y: float, code: str, qty: int) -> dict[str, Any]:
    """Đặt số lượng một món trong giỏ (0 = bỏ ra). Chỉ giữ giá, chưa trừ xu hay trừ kho."""
    shop = _catalog_shop(shop_id)
    data = get_game_data()
    rules = data.shops.basket
    ctx = _enter(db, user, shop, x, y)
    character, now = ctx.character, ctx.now
    basket = _basket(db, character.id)
    if basket and (basket.expires_at <= now or basket.shop_id != shop.id):
        discard(db, character.id)
        db.expunge(basket)
        basket = None
    items = dict(basket.items) if basket else {}
    if qty == 0:
        items.pop(code, None)
    else:
        entry = shop.entry(code)
        if entry is None:
            raise GameError("NOT_FOR_SALE", "Tiệm này không bán món đó.", 409)
        if code not in items and entry not in on_shelf(shop, now):
            raise GameError("NOT_ON_SHELF", f"Hôm nay {shop.name} không bày {item_name(code)}.", 409, details={"code": code})
        if code in data.wear:
            if qty > 1:
                raise GameError("ONE_PER_WEAR", "Mỗi món đồ mặc chỉ cần một cái.", 422)
            if code in wardrobe_service.owned_codes(db, character.id):
                raise GameError("ALREADY_OWNED", "Món này đã có trong tủ đồ của bạn.", 409)
            if shop.salon:  # mỗi lần làm một kiểu và một màu: chọn cái mới thì thay cái cũ
                items = {c: v for c, v in items.items() if c == code or c.split(":")[0] != code.split(":")[0]}
        if reason := locked_reason(db, character, code):
            raise GameError("SKILL_TOO_LOW", reason, 409)
        left = remaining(entry, sold_today(db, shop, now))
        if left is not None and qty > left:
            raise GameError("OUT_OF_STOCK", f"{item_name(code)} hôm nay chỉ còn {left}.", 409, details={"code": code})
        price = items[code]["price"] if code in items else unit_price(shop, entry, now)[0]
        items[code] = {"qty": qty, "price": price}
        if sum(i["qty"] for i in items.values()) > rules.max_items:
            raise GameError("BASKET_FULL", f"Giỏ chỉ đựng tối đa {rules.max_items} món.", 409)
    if not items:
        discard(db, character.id)
        if basket:
            db.expunge(basket)
        basket = None
    elif basket is None:
        basket = ShoppingBasket(character_id=character.id, shop_id=shop.id, items=items, created_at=now,
                                expires_at=now + timedelta(minutes=rules.expires_minutes))
        db.add(basket)
    else:
        basket.items = items
    db.commit()
    _sync_held(db, character.id)
    return {"basket": _basket_out(basket)}


def cancel(db: Session, user: User) -> dict[str, Any]:
    character = get_character(db, user)
    discard(db, character.id)
    db.commit()
    _sync_held(db, character.id)
    return {"basket": None}


def checkout(db: Session, user: User, shop_id: str, x: float, y: float, deliver: bool = False) -> dict[str, Any]:
    """deliver: trả thêm phí để hàng vào thẳng kho ở nhà thay vì vào túi."""
    shop = _catalog_shop(shop_id)
    ctx = _enter(db, user, shop, x, y)
    character, now = ctx.character, ctx.now
    data = get_game_data()
    basket = _basket(db, character.id)
    if basket is None or basket.shop_id != shop.id:
        raise GameError("EMPTY_BASKET", "Bạn chưa chọn kiểu hay màu tóc nào." if shop.salon else "Giỏ của bạn đang trống.", 409)
    items, count, expired = basket.items, _count(basket), basket.expires_at <= now
    discard(db, character.id)
    db.expunge(basket)
    if expired:
        db.commit()
        _sync_held(db, character.id)
        raise GameError("BASKET_EXPIRED", "Hết giờ giữ giá rồi, bạn chọn lại giúp nhé." if shop.salon else "Giỏ đã hết hạn, bạn chọn lại giúp nhé.", 409)
    total = sum(i["qty"] * i["price"] for i in items.values())
    goods = _goods(items)
    if deliver:
        if not goods:
            raise GameError("NOTHING_TO_DELIVER", "Đồ mặc vào thẳng tủ đồ rồi, không cần gửi về nhà.", 409)
        total += storage_service.delivery_fee(goods)
    change_coins(db, character, -total, "shop_checkout", ref=f"{shop.id}:{count}")
    owned = wardrobe_service.owned_codes(db, character.id)
    inventory, wardrobe = [], []
    # Trừ kho theo thứ tự mã cố định để hai người thanh toán cùng lúc không khóa chéo nhau
    for code, line in sorted(items.items()):
        entry = shop.entry(code)
        if entry is None:
            raise GameError("NOT_FOR_SALE", f"{item_name(code)} không còn bán nữa, bỏ khỏi giỏ giúp nhé.", 409, details={"code": code})
        if reason := locked_reason(db, character, code):
            raise GameError("SKILL_TOO_LOW", reason, 409)
        take_stock(db, shop, entry, line["qty"], now)
        if code in data.wear:
            if code in owned:
                raise GameError("ALREADY_OWNED", f"{item_name(code)} đã có trong tủ đồ, bỏ khỏi giỏ giúp nhé.", 409, details={"code": code})
            wardrobe_service.grant(db, character.id, code)
            wardrobe.append(code)
        elif not deliver:
            inventory.append({"item_code": code, "quantity": add_item(db, character.id, code, line["qty"])})
    if deliver:
        storage_service.deliver(db, character, goods)
    if shop.salon:
        wardrobe_service.set_hair(character, items)
    db.commit()
    _sync_held(db, character.id)
    message = f"Đã mua {count} món, hết {total} xu." + (" Hàng đã về kho ở nhà." if deliver else "")
    if shop.salon:
        from app.websocket.hub import hub

        hub.update_look(character)
        message = f"Tóc mới xinh quá! Hết {total} xu, lần sau muốn đổi lại thì không mất xu."
    return {"message": message, "total": total, "inventory": inventory, "wardrobe": wardrobe}


def change_hair(db: Session, user: User, shop_id: str, x: float, y: float, hair_style: str | None, hair_color: str | None) -> Character:
    """Salon: đổi sang kiểu/màu tóc đã có, miễn phí."""
    shop = _catalog_shop(shop_id)
    if not shop.salon:
        raise GameError("SALON_ONLY", f"{shop.name} không làm tóc.", 409)
    character = _enter(db, user, shop, x, y).character
    wardrobe_service.restyle(db, character, hair_style, hair_color)
    db.commit()
    return character


def try_on(db: Session, user: User, shop_id: str, x: float, y: float, codes: list[str]) -> dict[str, Any]:
    """Phòng thử đồ: trả về bộ đồ khi mặc thử và chỉ số, không trừ xu, không đổi đồ đang mặc."""
    shop = _catalog_shop(shop_id)
    if not shop.fitting_room:
        raise GameError("NO_FITTING_ROOM", f"{shop.name} không có phòng thử đồ.", 409)
    if any(shop.entry(c) is None for c in codes):
        raise GameError("NOT_FOR_SALE", "Chỉ thử được đồ tiệm đang bán.", 409)
    character = _enter(db, user, shop, x, y).character
    slots = wardrobe_service.complete(character, wardrobe_service.put_on(
        wardrobe_service.slots_of(character), [c for c in codes if not c.startswith(DYE_PREFIX)]))
    db.commit()
    return {"slots": slots, "hair_color": wardrobe_service.dye_hex(codes) or character.hair_color, "gear": wardrobe_service.gear(character, slots), "current_gear": wardrobe_service.gear(character)}
