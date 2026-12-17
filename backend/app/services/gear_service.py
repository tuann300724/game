"""Cần câu (sở hữu, độ bền, sửa) và mồi câu. Giá, độ bền, cấp mở khóa ở data/fish.json."""
from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Character, CharacterRod, CharacterTackle, InventoryItem, User
from app.services import catch_service, clock
from app.services.environment import game_clock
from app.services.errors import GameError
from app.services.game_data import HUB_MAP, BaitDef, RodDef, ShopDef, get_game_data
from app.services.inventory_service import add_item, change_coins, lock_character, remove_item
from app.services.progression import get_skills


# ---------- Đọc ----------
def owned_rod(db: Session, character_id: int, level: int) -> CharacterRod | None:
    return db.scalar(select(CharacterRod).where(CharacterRod.character_id == character_id, CharacterRod.rod_level == level)
                     .execution_options(populate_existing=True))


def _baits(db: Session, character_id: int) -> dict[str, int]:
    """Mồi có trong túi: {id mồi: số lượng}, rẻ trước."""
    rows = dict(db.execute(select(InventoryItem.item_code, InventoryItem.quantity).where(
        InventoryItem.character_id == character_id, InventoryItem.item_code.startswith("bait_", autoescape=True))).all())
    baits = sorted(get_game_data().fish.baits, key=lambda b: b.price)
    return {b.id: rows[b.item_code] for b in baits if b.item_code in rows}


def _today(now: datetime) -> int:
    return game_clock(now, get_game_data().environment).day


def _may_get_bait(character: Character, baits: dict[str, int], today: int) -> bool:
    cheapest = min(b.price for b in get_game_data().fish.baits)
    return not baits and character.coins < cheapest and character.free_bait_day != today


def _may_repair_free(character: Character, rod: RodDef, durability: int, today: int) -> bool:
    return (rod.level == get_game_data().fish.free_help.rod_level and durability < rod.durability
            and character.coins < rod.repair_price(durability) and character.free_repair_day != today)


def view(db: Session, character: Character) -> dict[str, Any]:
    cfg = get_game_data().fish
    today = _today(clock.utcnow())
    baits = _baits(db, character.id)
    rods = db.execute(select(CharacterRod.rod_level, CharacterRod.durability)
                      .where(CharacterRod.character_id == character.id).order_by(CharacterRod.rod_level)).all()
    return {
        "rod_level": character.rod_level,
        "rods": [{
            "level": level,
            "durability": durability,
            "repair_price": cfg.rod(level).repair_price(durability),
            "free_repair": _may_repair_free(character, cfg.rod(level), durability, today),
        } for level, durability in rods],
        "bait": character.bait_id,
        "baits": baits,
        "tackle": sorted(db.scalars(select(CharacterTackle.tackle_id).where(CharacterTackle.character_id == character.id))),
        "free_bait": _may_get_bait(character, baits, today),
    }


# ---------- Thay đổi (bên gọi đã khóa nhân vật) ----------
def grant_rod(db: Session, character_id: int, level: int) -> None:
    db.add(CharacterRod(character_id=character_id, rod_level=level, durability=get_game_data().fish.rod(level).durability))
    db.flush()


def require_bait(db: Session, character: Character, bait_id: str) -> BaitDef:
    """Mồi dùng để quăng: có thật trong túi và đủ cấp."""
    cfg = get_game_data().fish
    bait = cfg.baits_by_id().get(bait_id)
    if bait is None:
        raise GameError("UNKNOWN_BAIT", "Không có loại mồi này.", 422)
    baits = _baits(db, character.id)
    if not baits:
        raise GameError("NO_BAIT", "Hết mồi rồi! Ghé Tiệm Cá ở làng, Chợ Nổi hoặc tiệm ở cảng mua thêm nhé.", 409)
    if bait.id not in baits:
        raise GameError("NO_BAIT", f"Bạn hết {bait.name} rồi, đổi sang mồi khác nhé.", 409)
    if get_skills(db, character.id)["fishing"].level < bait.required_fishing_level:
        raise GameError("SKILL_TOO_LOW", f"Cần kỹ năng Câu cá cấp {bait.required_fishing_level} để dùng {bait.name}.", 409)
    return bait


def settle_bait(db: Session, character: Character) -> BaitDef | None:
    """Hết mồi đang dùng thì chuyển sang loại rẻ nhất còn lại dùng được. Trả về mồi mới nếu có đổi."""
    baits = _baits(db, character.id)
    if character.bait_id in baits:
        return None
    by_id, level = get_game_data().fish.baits_by_id(), get_skills(db, character.id)["fishing"].level
    for bait_id in baits:
        if level >= by_id[bait_id].required_fishing_level:
            character.bait_id = bait_id
            return by_id[bait_id]
    return None


# ---------- Thao tác ----------
def _at_shop(db: Session, user: User, x: float, y: float) -> tuple[Character, datetime, ShopDef]:
    """Khóa nhân vật và kiểm tra đang đứng trước tiệm bán cần câu (Tiệm Cá ở Sảnh, Tiệm Cần Câu ở cảng)."""
    from app.services.character_service import get_character
    from app.services.interaction import begin_action
    from app.services.shop_service import require_shop_nearby

    data, here = get_game_data(), get_character(db, user).map_id
    sold_at = {data.shop_map(s) for s in data.shops.shops if s.sells_rods}
    ctx = begin_action(db, user, x, y, cooldown="shop", map_id=here if here in sold_at else HUB_MAP)
    shop = require_shop_nearby(ctx.character, lambda s: s.sells_rods)
    _lock(db, ctx.character)
    return ctx.character, ctx.now, shop


def _lock(db: Session, character: Character) -> None:
    lock_character(db, character.id)
    db.refresh(character, ["coins", "rod_level", "bait_id", "free_bait_day", "free_repair_day"])


def _rod_def(level: int) -> RodDef:
    cfg = get_game_data().fish
    if level > len(cfg.rods):
        raise GameError("UNKNOWN_ROD", "Không có loại cần này.", 404)
    return cfg.rod(level)


def buy_rod(db: Session, user: User, x: float, y: float, level: int) -> dict[str, Any]:
    rod = _rod_def(level)
    character, now, shop = _at_shop(db, user, x, y)
    if owned_rod(db, character.id, level) is not None:
        raise GameError("ROD_OWNED", f"Bạn có {rod.name} rồi.", 409)
    price = _pay_for(db, character, shop, f"rod:{level}", rod, now, "rod_buy", str(level))
    grant_rod(db, character.id, level)
    character.rod_level = level
    db.commit()
    return {"message": f"Đã mua {rod.name}, hết {price} xu!" if price != rod.price else f"Đã mua {rod.name}!"}


def _pay_for(db: Session, character: Character, shop: ShopDef, code: str, gear: Any, now: datetime, reason: str, ref: str) -> int:
    """Kiểm tra món có trên kệ hôm nay, đủ cấp, còn hàng rồi trừ xu theo giá của tiệm."""
    from app.services.stock_service import on_shelf, take_stock, unit_price

    entry = shop.entry(code)
    if entry is None or entry not in on_shelf(shop, now):
        raise GameError("NOT_FOR_SALE", f"{shop.name} không bán {gear.name}.", 409)
    if get_skills(db, character.id)["fishing"].level < gear.required_fishing_level:
        raise GameError("SKILL_TOO_LOW", f"Cần kỹ năng Câu cá cấp {gear.required_fishing_level} để dùng {gear.name}.", 409)
    price = unit_price(shop, entry, now)[0]
    change_coins(db, character, -price, reason, ref=ref)
    take_stock(db, shop, entry, 1, now)
    return price


def buy_tackle(db: Session, user: User, x: float, y: float, tackle_id: str) -> dict[str, Any]:
    """Mua dây, phao, lưới, thùng đá: có là dùng luôn món tốt nhất."""
    tackle = get_game_data().fish.tackle_by_id().get(tackle_id)
    if tackle is None:
        raise GameError("UNKNOWN_TACKLE", "Không có món này.", 404)
    character, now, shop = _at_shop(db, user, x, y)
    if db.get(CharacterTackle, (character.id, tackle.id)) is not None:
        raise GameError("TACKLE_OWNED", f"Bạn có {tackle.name} rồi.", 409)
    best = catch_service.best_tackle(db, character.id).get(tackle.kind)
    if best and best.level > tackle.level:
        raise GameError("TACKLE_OWNED", f"Bạn đang dùng {best.name} tốt hơn rồi.", 409)
    price = _pay_for(db, character, shop, f"tackle:{tackle.id}", tackle, now, "tackle_buy", tackle.id)
    db.add(CharacterTackle(character_id=character.id, tackle_id=tackle.id, bought_at=now))
    db.commit()
    return {"message": f"Đã lắp {tackle.name}, hết {price} xu. {tackle.desc}"}


def craft_rod(db: Session, user: User, x: float, y: float, level: int) -> dict[str, Any]:
    """Chế cần huyền thoại: đủ cấp, có cần trước đó, đủ nguyên liệu và tiền công."""
    data, rod = get_game_data(), _rod_def(level)
    if rod.craft is None:
        raise GameError("NOT_CRAFTABLE", f"{rod.name} mua ở tiệm được, không cần chế.", 409)
    character, _, shop = _at_shop(db, user, x, y)
    if shop.id != rod.craft.shop:
        maker = next(s for s in data.shops.shops if s.id == rod.craft.shop)
        raise GameError("WRONG_SHOP", f"Chỉ {maker.name} mới biết chế {rod.name}.", 409)
    if owned_rod(db, character.id, level) is not None:
        raise GameError("ROD_OWNED", f"Bạn có {rod.name} rồi.", 409)
    if get_skills(db, character.id)["fishing"].level < rod.required_fishing_level:
        raise GameError("SKILL_TOO_LOW", f"Cần kỹ năng Câu cá cấp {rod.required_fishing_level} để dùng {rod.name}.", 409)
    if owned_rod(db, character.id, rod.craft.needs_rod) is None:
        raise GameError("ROD_NOT_OWNED", f"Phải có {data.fish.rod(rod.craft.needs_rod).name} trước đã.", 409)
    inventory = [{"item_code": c, "quantity": remove_item(db, character.id, c, q)} for c, q in rod.craft.items.items()]
    change_coins(db, character, -rod.craft.coins, "rod_craft", ref=str(level))
    grant_rod(db, character.id, level)
    character.rod_level = level
    db.commit()
    return {"message": f"🐉 {rod.name} đã hoàn thành! Cả bến cảng trầm trồ nhìn bạn.", "inventory": inventory}


def repair_rod(db: Session, user: User, x: float, y: float, level: int) -> dict[str, Any]:
    rod = _rod_def(level)
    character, now, _ = _at_shop(db, user, x, y)
    owned = owned_rod(db, character.id, level)
    if owned is None:
        raise GameError("ROD_NOT_OWNED", f"Bạn chưa có {rod.name}.", 409)
    if owned.durability >= rod.durability:
        raise GameError("ROD_FULL", f"{rod.name} còn nguyên, chưa cần sửa đâu.", 409)
    price = rod.repair_price(owned.durability)
    today = _today(now)
    if _may_repair_free(character, rod, owned.durability, today):
        character.free_repair_day = today
        message = f"Chủ tiệm sửa giúp {rod.name} miễn phí hôm nay!"
    else:
        change_coins(db, character, -price, "rod_repair", ref=str(level))
        message = f"Đã sửa {rod.name} như mới, hết {price} xu."
    owned.durability = rod.durability
    db.commit()
    return {"message": message}


def free_bait(db: Session, user: User, x: float, y: float) -> dict[str, Any]:
    cfg = get_game_data().fish
    character, now, _ = _at_shop(db, user, x, y)
    today = _today(now)
    if character.free_bait_day == today:
        raise GameError("FREE_BAIT_TAKEN", "Hôm nay bạn nhận mồi miễn phí rồi, mai quay lại nhé.", 409)
    if not _may_get_bait(character, _baits(db, character.id), today):
        raise GameError("FREE_BAIT_NOT_NEEDED", "Mồi miễn phí chỉ dành cho lúc hết sạch mồi và không đủ xu thôi nhé.", 409)
    bait, qty = cfg.baits_by_id()[cfg.free_help.bait], cfg.free_help.bait_quantity
    inventory = [{"item_code": bait.item_code, "quantity": add_item(db, character.id, bait.item_code, qty)}]
    character.free_bait_day = today
    settle_bait(db, character)
    db.commit()
    return {"message": f"Chủ tiệm tặng bạn {qty} {bait.name}!", "inventory": inventory}


def equip(db: Session, user: User, rod_level: int | None, bait_id: str | None) -> dict[str, Any]:
    """Đổi cần hoặc mồi đang dùng (làm được ở mọi nơi). Lượt câu đang dở vẫn tính theo đồ lúc quăng."""
    from app.services.character_service import get_character

    character = get_character(db, user)
    _lock(db, character)
    names = []
    if rod_level is not None:
        rod = _rod_def(rod_level)
        if owned_rod(db, character.id, rod_level) is None:
            raise GameError("ROD_NOT_OWNED", f"Bạn chưa có {rod.name}.", 409)
        character.rod_level = rod_level
        names.append(rod.name)
    if bait_id is not None:
        bait = require_bait(db, character, bait_id)
        character.bait_id = bait.id
        names.append(bait.name)
    db.commit()
    return {"message": f"Đang dùng {' và '.join(names)}." if names else "Không có gì thay đổi."}
