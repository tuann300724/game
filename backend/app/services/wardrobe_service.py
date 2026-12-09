"""Tủ đồ: món đã sở hữu, thay đồ ở nhà (kể cả đồ một mảnh), tóc ở salon và các bộ trang phục đã lưu."""
from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Character, House, OutfitPreset, WardrobeItem
from app.services import vitals_service
from app.services.chat_filter import clean_text, filter_text
from app.services.errors import GameError
from app.services.game_data import DYE_PREFIX, HOME_MAP, WEAR_SLOTS, get_game_data

PRESET_NAME_MAX = 24


def at_home(db: Session, character: Character) -> bool:
    """Đang ở đảo của mình hoặc trong nhà mình (nhà bạn bè thì không tính)."""
    from app.websocket.hub import hub

    peer = hub.peers.get(character.id)
    if peer is None or peer.scene == "island":
        return (peer or character).map_id == HOME_MAP
    return peer.scene in {f"house:{i}" for i in db.scalars(select(House.id).where(House.owner_id == character.id))}


def _require_home(db: Session, character: Character) -> None:
    if not at_home(db, character):
        raise GameError("NOT_AT_HOME", "Về nhà rồi mới thay đồ được nhé.", 409)


def owned_codes(db: Session, character_id: int) -> set[str]:
    """Đồ đã có, cộng với "none" (không đội / không đeo gì)."""
    basic = {code for code, o in get_game_data().wear.items() if o.starter}
    return basic | set(db.scalars(select(WardrobeItem.item_code).where(WardrobeItem.character_id == character_id)))


def require_owned(db: Session, character_id: int, slots: dict[str, str]) -> None:
    owned = owned_codes(db, character_id)
    for slot, choice in slots.items():
        code = f"{slot}:{choice}"
        if code not in owned:
            option = get_game_data().wear.get(code)
            raise GameError("NOT_OWNED", f"Bạn chưa có {option.name if option else 'món này'} trong tủ đồ.", 403, details={"code": code})


def grant(db: Session, character_id: int, code: str) -> None:
    db.add(WardrobeItem(character_id=character_id, item_code=code))


def slots_of(character: Character) -> dict[str, str]:
    return get_game_data().character.worn(character.gender, character.hair_style, character.outfit, character.look or {})


def grant_worn(db: Session, character: Character) -> None:
    for slot, choice in slots_of(character).items():
        code = f"{slot}:{choice}"
        if not get_game_data().wear[code].starter:
            grant(db, character.id, code)
    dye = next(d for d in get_game_data().character.all_dyes if d.hex == character.hair_color)
    grant(db, character.id, f"{DYE_PREFIX}{dye.id}")


def dye_hex(codes: Iterable[str]) -> str | None:
    """Màu của thuốc nhuộm chọn sau cùng trong danh sách mã."""
    dyes = {f"{DYE_PREFIX}{d.id}": d.hex for d in get_game_data().character.all_dyes}
    return next((dyes[c] for c in reversed(list(codes)) if c in dyes), None)


def require_hair_color(db: Session, character: Character, color: str) -> None:
    dye = next((d for d in get_game_data().character.all_dyes if d.hex == color), None)
    if dye is None:
        raise GameError("INVALID_HAIR_COLOR", "Màu tóc không có trong bảng màu.", 422)
    code = f"{DYE_PREFIX}{dye.id}"
    if code not in owned_codes(db, character.id):
        raise GameError("NOT_OWNED", f"Màu {dye.name} phải nhuộm ở Kéo Vàng Salon.", 403, details={"code": code})


def set_hair(character: Character, codes: Iterable[str]) -> None:
    """Salon: đổi kiểu và màu tóc theo các món vừa mua (trùng loại thì lấy món chọn sau)."""
    codes = list(codes)
    character.hair_color = dye_hex(codes) or character.hair_color
    for code in codes:
        if code.startswith("hair_style:"):
            character.hair_style = code.split(":", 1)[1]


def restyle(db: Session, character: Character, hair_style: str | None, hair_color: str | None) -> None:
    """Salon: đổi sang kiểu tóc, màu tóc đã có, không mất xu."""
    if hair_style:
        require_owned(db, character.id, {"hair_style": hair_style})
        character.hair_style = hair_style
    if hair_color:
        require_hair_color(db, character, hair_color.lower())
        character.hair_color = hair_color.lower()


def put_on(slots: dict[str, str], codes: Iterable[str]) -> dict[str, str]:
    """Mặc thêm các món vào bộ hiện tại.

    Mặc đồ một mảnh thì cởi quần; mặc quần thì đồ một mảnh được thay bằng áo cơ bản.
    Chọn cả hai cùng lúc thì báo lỗi.
    """
    data = get_game_data()
    cfg = data.character
    picked: dict[str, str] = {}
    for code in codes:
        if code not in data.wear or code.startswith(DYE_PREFIX):
            raise GameError("UNKNOWN_ITEM", "Không có món đồ này.", 422)
        slot, choice = code.split(":", 1)
        picked[slot] = choice
    one_piece = cfg.is_one_piece(picked.get("outfit", ""))
    if one_piece and "bottom" in picked:
        raise GameError("SLOT_CONFLICT", "Đồ một mảnh chiếm cả chỗ áo và quần, không mặc cùng quần/váy được.", 422)
    out = {**slots, **picked}
    if one_piece:
        out.pop("bottom", None)
    elif "bottom" in picked and cfg.is_one_piece(out["outfit"]):
        out["outfit"] = cfg.outfits[0].id
    return out


def complete(character: Character, slots: dict[str, str]) -> dict[str, str]:
    """Điền quần mặc định khi vừa cởi đồ một mảnh mà chưa chọn quần."""
    look = {k: v for k, v in slots.items() if k not in ("hair_style", "outfit")}
    return get_game_data().character.worn(character.gender, slots["hair_style"], slots["outfit"], look)


def gear(character: Character, slots: dict[str, str] | None = None) -> dict[str, float]:
    g = vitals_service.clothing(character, slots=slots)
    return {"insulation": g.insulation, "waterproof": g.waterproof, "breathability": g.breathability}


def _fill_owned(db: Session, character: Character, slots: dict[str, str], wanted: dict[str, str]) -> dict[str, str]:
    """Cởi đồ một mảnh thì áo/quần bù vào phải là món đã có; chưa có món nào thì nhắc đi mua."""
    cfg, owned = get_game_data().character, owned_codes(db, character.id)
    out = dict(slots)
    for slot, name in (("outfit", "áo"), ("bottom", "quần hoặc váy")):
        if slot not in slots or wanted.get(slot) == slots[slot] or f"{slot}:{slots[slot]}" in owned:
            continue
        spare = next((o.id for o in cfg.wear_options(slot) if not o.one_piece and f"{slot}:{o.id}" in owned), None)
        if spare is None:
            raise GameError("NOTHING_TO_WEAR", f"Bạn chưa có {name} để mặc cùng, ghé tiệm mua thêm nhé.", 409)
        out[slot] = spare
    return out


def _apply(db: Session, character: Character, slots: dict[str, str], wanted: dict[str, str]) -> None:
    """wanted: món người chơi tự chọn; phần còn lại được tự bù cho đủ bộ."""
    slots = _fill_owned(db, character, complete(character, slots), wanted)
    require_owned(db, character.id, slots)
    vitals_service.settle(db, character)  # tính phần thời gian đã qua theo bộ đồ cũ
    character.hair_style, character.outfit = slots["hair_style"], slots["outfit"]
    look = {k: v for k, v in (character.look or {}).items() if k not in WEAR_SLOTS}
    character.look = look | {k: v for k, v in slots.items() if k not in ("hair_style", "outfit")}


def wear(db: Session, character: Character, codes: list[str]) -> None:
    _require_home(db, character)
    if any(c.startswith(("hair_style:", DYE_PREFIX)) for c in codes):
        raise GameError("SALON_ONLY", "Muốn đổi tóc thì ghé Kéo Vàng Salon ở thành phố nhé.", 409)
    _apply(db, character, put_on(slots_of(character), codes), dict(c.split(":", 1) for c in codes))
    db.commit()


# ---------- Bộ trang phục ----------
def _preset(db: Session, character_id: int, slot: int) -> OutfitPreset | None:
    if not 1 <= slot <= get_game_data().character.max_outfit_presets:
        raise GameError("INVALID_SLOT", "Ô lưu trang phục không hợp lệ.", 422)
    return db.scalar(select(OutfitPreset).where(OutfitPreset.character_id == character_id, OutfitPreset.slot == slot))


def save_preset(db: Session, character: Character, slot: int, name: str) -> None:
    """Lưu bộ đang mặc (đè lên bộ cũ ở ô này)."""
    chat = get_game_data().realtime.chat
    title = filter_text(clean_text(name, PRESET_NAME_MAX), chat.banned_words, chat.replacement)[0][:32] or f"Bộ {slot}"
    preset = _preset(db, character.id, slot)
    if preset is None:
        preset = OutfitPreset(character_id=character.id, slot=slot)
        db.add(preset)
    preset.name = title
    preset.data = {"shirt_color": character.shirt_color, "slots": slots_of(character)}
    db.commit()


def _preset_slots(character: Character, preset: OutfitPreset) -> dict[str, str]:
    """Bộ đã lưu chỉ đổi quần áo, tóc giữ kiểu hiện tại."""
    return {**preset.data["slots"], "hair_style": character.hair_style}


def wear_preset(db: Session, character: Character, slot: int) -> None:
    _require_home(db, character)
    preset = _preset(db, character.id, slot)
    if preset is None:
        raise GameError("NO_PRESET", "Ô này chưa lưu bộ nào.", 404)
    _apply(db, character, _preset_slots(character, preset), preset.data["slots"])
    character.shirt_color = preset.data["shirt_color"]
    db.commit()


def delete_preset(db: Session, character: Character, slot: int) -> None:
    preset = _preset(db, character.id, slot)
    if preset is not None:
        db.delete(preset)
        db.commit()


def payload(db: Session, character: Character) -> dict[str, Any]:
    presets = db.scalars(select(OutfitPreset).where(OutfitPreset.character_id == character.id).order_by(OutfitPreset.slot))
    return {
        "owned": sorted(owned_codes(db, character.id)),
        "worn": slots_of(character),
        "gear": gear(character),
        "at_home": at_home(db, character),
        "presets": [{"slot": p.slot, "name": p.name, **p.data, "slots": _preset_slots(character, p), "gear": gear(character, p.data["slots"])}
                    for p in presets],
        "max_presets": get_game_data().character.max_outfit_presets,
    }
