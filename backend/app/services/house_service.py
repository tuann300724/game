"""Nghiệp vụ nhà ở: nhà tặng sẵn trên đảo riêng, nâng cấp, kho nội thất, trang trí trong/ngoài, bố cục, lưu bút, thích.

Mỗi người chơi có đúng một căn nhà, đặt ở lô cố định (home_lot) trên đảo riêng của mình.
Trong nhà: chủ nhà chọn ai vào được (riêng tư / chỉ bạn bè / công khai). Ngoài đảo vẫn chỉ mình chủ đảo lên được.

Mọi thay đổi trong một lần "Lưu" được tính toán và kiểm tra hoàn toàn trong bộ nhớ trước,
chỉ khi hợp lệ mới ghi xuống database trong cùng một transaction; lỗi ở bất kỳ bước nào → rollback toàn bộ.
"""
from __future__ import annotations

import logging
import math
import re
import threading
import unicodedata
from typing import Any

from sqlalchemy import delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import (
    Character,
    Friendship,
    FurnitureInventory,
    GuestbookEntry,
    House,
    HouseFixtureSkin,
    HouseLayout,
    HouseLike,
    PlacedFurniture,
    User,
)
from app.services import character_service, clock
from app.services.chat_filter import filter_text
from app.services.errors import GameError
from app.services.game_data import HOME_MAP, HUB_MAP, GameData, HouseTemplate, get_game_data
from app.services.house_rules import LayoutError, Spec, compute_beauty, fit_legacy, fit_to_template, room_of, validate_layout
from app.services.interaction import begin_action, distance_to_rect
from app.services.inventory_service import change_coins
from app.services.progress_service import record, record_max
from app.services.rate_limit import cooldowns

logger = logging.getLogger(__name__)
LAYOUT_VERSION = 2  # bố cục lưu theo tọa độ nhà chia phòng
_SIGN_ALLOWED = re.compile(r"^[\w !?.,'\-♥]*$", re.UNICODE)


# ---------------- Tiện ích ----------------
def _data() -> GameData:
    return get_game_data()


def _template(template_id: str) -> HouseTemplate:
    t = _data().housing.template(template_id)
    if t is None:
        raise GameError("UNKNOWN_TEMPLATE", "Mẫu nhà không tồn tại.", 422)
    return t


def lot_rect_px() -> tuple[float, float, float, float]:
    """Hình chữ nhật (px) của lô nhà trên đảo riêng — mọi đảo dùng chung một khuôn."""
    home = _data().home
    lot = home.home_lot
    assert lot is not None  # đã kiểm tra khi nạp số liệu
    s = home.tile_size
    return lot.x * s, lot.y * s, lot.w * s, lot.h * s


def door_point() -> tuple[float, float]:
    """Cửa nhà: giữa cạnh dưới thân nhà (thân nhà chiếm 2 hàng ô trên cùng của lô)."""
    return _data().home.home_door()


def ensure_house(db: Session, character: Character) -> House:
    """Đảm bảo người chơi có nhà trên đảo riêng (tặng miễn phí). Nhà cũ nhỏ hơn mẫu tặng thì được nâng lên miễn phí.

    Không commit — người gọi commit cùng transaction của mình.
    """
    data = _data()
    rules = data.housing.rules
    gift = _template(rules.starting_template)
    house = _owned_house(db, character.id, lock=True)
    if house is None:
        d = data.housing.defaults
        house = House(
            owner_id=character.id, template_id=gift.id, lot_index=None,
            wall_color=d.wall_color.lower(), roof_color=d.roof_color.lower(), fence_style=d.fence_style,
            mailbox_style=d.mailbox_style, sign_text="", floor_style=d.floor_style, wallpaper=d.wallpaper,
            lighting=d.lighting, lights_on=True, access=d.access,
        )
        db.add(house)
        db.flush()
        # Nội thất cơ bản bày sẵn cho người mới
        db.add_all(_new_row(house.id, Spec(key=i, **f.model_dump()), gift) for i, f in enumerate(data.housing.starting_furniture))
        db.flush()
        recompute_beauty(db, house)
        record(db, character.id, "house_bought", 1)
        return house
    current = _template(house.template_id)
    if current.tier < gift.tier:
        # Nhà cũ nhỏ hơn quà tặng: nâng miễn phí, giữ nội thất (món không vừa cất vào kho)
        _apply_fit(db, house, gift, *_fit(db, house, gift))
    return house


def _owned_house(db: Session, character_id: int, lock: bool = False) -> House | None:
    q = select(House).where(House.owner_id == character_id).order_by(House.id)
    if lock:
        q = q.with_for_update()
    return db.scalars(q).first()


def _require_house(db: Session, character_id: int, lock: bool = False) -> House:
    house = _owned_house(db, character_id, lock)
    if house is None:
        raise GameError("NO_HOUSE", "Không tìm thấy nhà của bạn — hãy về đảo nhà để nhận nhà nhé!", 404)
    return house


def _specs(db: Session, house_id: int) -> dict[int, Spec]:
    rows = db.scalars(select(PlacedFurniture).where(PlacedFurniture.house_id == house_id))
    return {
        r.id: Spec(key=r.id, furniture_id=r.furniture_id, floor=r.floor, layer=r.layer, x=r.x, y=r.y, rotation=r.rotation)
        for r in rows
    }


def storage_map(db: Session, character_id: int) -> dict[str, int]:
    rows = db.scalars(select(FurnitureInventory).where(FurnitureInventory.character_id == character_id))
    return {r.furniture_id: r.quantity for r in rows if r.quantity > 0}


def _write_storage(db: Session, character_id: int, wanted: dict[str, int]) -> None:
    """Ghi lại kho theo bản đồ số lượng mong muốn (xóa dòng về 0)."""
    rows = {r.furniture_id: r for r in db.scalars(
        select(FurnitureInventory).where(FurnitureInventory.character_id == character_id))}
    for fid, qty in wanted.items():
        if qty < 0:
            raise GameError("NOT_OWNED", "Bạn không đủ món đồ này trong kho.", 409)
        row = rows.pop(fid, None)
        if qty == 0:
            if row is not None:
                db.delete(row)
        elif row is None:
            db.add(FurnitureInventory(character_id=character_id, furniture_id=fid, quantity=qty))
        else:
            row.quantity = qty


def add_to_storage(db: Session, character_id: int, gained: dict[str, int]) -> None:
    """Cất thêm nội thất vào kho (vd. nhận quà)."""
    storage = storage_map(db, character_id)
    _write_storage(db, character_id, storage | {fid: storage.get(fid, 0) + qty for fid, qty in gained.items()})


def are_friends(db: Session, a: int, b: int) -> bool:
    return db.scalar(
        select(Friendship.id).where(
            Friendship.status == "accepted",
            or_(
                (Friendship.requester_id == a) & (Friendship.addressee_id == b),
                (Friendship.requester_id == b) & (Friendship.addressee_id == a),
            ),
        )
    ) is not None


def can_view(db: Session, viewer_id: int, house: House) -> bool:
    """Ai vào được nhà: chủ nhà luôn được, người khác tùy quyền chủ nhà chọn."""
    if house.owner_id == viewer_id or house.access == "public":
        return True
    return house.access == "friends" and are_friends(db, viewer_id, house.owner_id)


def _require_view(db: Session, viewer_id: int, house_id: int) -> House:
    house = db.get(House, house_id)
    if house is None:
        raise GameError("HOUSE_NOT_FOUND", "Không tìm thấy căn nhà này.", 404)
    if not can_view(db, viewer_id, house):
        why = "Nhà này chỉ mở cửa cho bạn bè của chủ nhà." if house.access == "friends" else "Chủ nhà đang đóng cửa, chưa đón khách."
        raise GameError("HOUSE_PRIVATE", why, 403)
    return house


def _evict_guests(db: Session, house: House) -> None:
    """Quyền vào nhà vừa đổi (gọi sau commit): khách không còn được phép thì mời ra ngoài."""
    from app.websocket.hub import hub

    hub.evict([cid for cid in hub.guests_in(house.id) if not can_view(db, cid, house)], house.id)


def _notify_guests(house: House) -> None:
    """Nhà vừa đổi nội thất (gọi sau commit): khách đang ở trong tải lại để thấy."""
    from app.websocket.hub import hub

    if guests := hub.guests_in(house.id):
        hub.push({"type": "house_changed", "house_id": house.id}, set(guests))


def _is_custom_exterior(house: House) -> bool:
    d = _data().housing.defaults
    return (
        house.wall_color != d.wall_color.lower() or house.roof_color != d.roof_color.lower()
        or house.fence_style != d.fence_style or house.mailbox_style != d.mailbox_style or bool(house.sign_text)
    )


def recompute_beauty(db: Session, house: House, specs: list[Spec] | None = None) -> int:
    data = _data()
    if specs is None:
        specs = list(_specs(db, house.id).values())
    d = data.housing.defaults
    house.beauty_score = compute_beauty(
        specs,
        data.furniture.by_id(),
        data.housing.beauty,
        _template(house.template_id),
        custom_floor=house.floor_style != d.floor_style,
        custom_wallpaper=house.wallpaper != d.wallpaper,
        custom_exterior=_is_custom_exterior(house),
    )
    return house.beauty_score


def _owner_name(db: Session, house: House) -> str:
    return db.scalar(select(Character.name).where(Character.id == house.owner_id)) or "?"


def _likes(db: Session, house_id: int) -> int:
    return db.scalar(select(func.count()).select_from(HouseLike).where(HouseLike.house_id == house_id)) or 0


def house_view(db: Session, house: House, viewer_id: int) -> dict[str, Any]:
    specs = _specs(db, house.id)
    liked = db.get(HouseLike, (house.id, viewer_id)) is not None
    return {
        "id": house.id,
        "owner_id": house.owner_id,
        "owner_name": _owner_name(db, house),
        "is_owner": house.owner_id == viewer_id,
        "template_id": house.template_id,
        "lot_index": house.lot_index,
        "exterior": {
            "wall_color": house.wall_color,
            "roof_color": house.roof_color,
            "fence_style": house.fence_style,
            "mailbox_style": house.mailbox_style,
            "sign_text": house.sign_text,
        },
        "interior": {
            "floor_style": house.floor_style,
            "wallpaper": house.wallpaper,
            "lighting": house.lighting,
            "lights_on": house.lights_on,
        },
        "fixtures": {r.fixture_id: r.skin for r in db.scalars(
            select(HouseFixtureSkin).where(HouseFixtureSkin.house_id == house.id))},
        "access": house.access,
        "beauty_score": house.beauty_score,
        "likes": _likes(db, house.id),
        "liked_by_me": liked,
        "placed": [
            {"id": s.key, "furniture_id": s.furniture_id, "floor": s.floor, "layer": s.layer, "x": s.x, "y": s.y,
             "rotation": s.rotation, "room_id": _room_id(s, _template(house.template_id))}
            for s in specs.values()
        ],
    }


def refresh_house_blocks(_db: Session) -> None:
    """Thân nhà trên đảo riêng là ô 'H' cố định trong bản đồ → không còn ô chặn động nào."""
    from app.services.movement import set_dynamic_blocked

    set_dynamic_blocked(set())


# ---------------- Đổi mẫu nhà ----------------
def _room_id(spec: Spec, template: HouseTemplate) -> str | None:
    room = room_of(spec, template, _data().housing.rules.wall_rows)
    return room.id if room else None


def _new_row(house_id: int, s: Spec, template: HouseTemplate) -> PlacedFurniture:
    return PlacedFurniture(house_id=house_id, furniture_id=s.furniture_id, floor=s.floor, room_id=_room_id(s, template),
                           layer=s.layer, x=s.x, y=s.y, rotation=s.rotation)


def _move_row(row: PlacedFurniture, s: Spec, template: HouseTemplate) -> None:
    row.floor, row.layer, row.x, row.y, row.rotation = s.floor, s.layer, s.x, s.y, s.rotation
    row.room_id = _room_id(s, template)


def _apply_fit(db: Session, house: House, template: HouseTemplate, kept: list[Spec], stored: list[Spec]) -> None:
    """Ghi kết quả dời đồ (chưa commit): món giữ lại đổi chỗ, món thừa vào kho nội thất. Thiếu món nào thì báo lỗi."""
    from app.services.storage_service import sync_containers

    rows = {r.id: r for r in db.scalars(select(PlacedFurniture).where(PlacedFurniture.house_id == house.id))}
    if sorted(rows) != sorted(int(s.key) for s in (*kept, *stored)):
        raise RuntimeError(f"Nhà {house.id}: số món sau khi dời không khớp")
    storage = storage_map(db, house.owner_id)
    for s in kept:
        _move_row(rows[int(s.key)], s, template)
    for s in stored:
        storage[s.furniture_id] = storage.get(s.furniture_id, 0) + 1
        db.delete(rows[int(s.key)])
    _write_storage(db, house.owner_id, storage)
    house.template_id = template.id
    sync_containers(db, house.id)
    fixtures = template.fixtures()
    for row in db.scalars(select(HouseFixtureSkin).where(HouseFixtureSkin.house_id == house.id)):
        if row.fixture_id not in fixtures:
            db.delete(row)
    recompute_beauty(db, house, kept)


def _fit(db: Session, house: House, target: HouseTemplate) -> tuple[list[Spec], list[Spec]]:
    data = _data()
    return fit_to_template(list(_specs(db, house.id).values()), _template(house.template_id), target,
                           data.furniture.by_id(), data.housing.rules.wall_rows)


def convert_legacy_houses(db: Session) -> tuple[int, int]:
    """Dời đồ của nhà chưa chia phòng (room_id trống) và bố cục đã lưu sang mẫu nhà mới. Chạy lại nhiều lần vẫn an toàn.

    Mỗi nhà một transaction: lỗi ở nhà nào thì nhà đó giữ nguyên dữ liệu cũ. Trả về (số nhà đã chuyển, số món vào kho).
    """
    data = _data()
    catalog, rows = data.furniture.by_id(), data.housing.rules.wall_rows
    todo = set(db.scalars(select(PlacedFurniture.house_id).where(
        PlacedFurniture.room_id.is_(None), PlacedFurniture.layer != "garden").distinct()))
    layouts = [r for r in db.scalars(select(HouseLayout)) if r.data.get("version") != LAYOUT_VERSION]
    done = moved = 0
    for house_id in sorted(todo | {r.house_id for r in layouts}):
        try:
            house = db.get(House, house_id, with_for_update=True)
            template = _template(house.template_id)
            if house_id in todo:
                kept, stored = fit_legacy(list(_specs(db, house_id).values()), template, catalog, rows)
                _apply_fit(db, house, template, kept, stored)
                moved += len(stored)
            for row in (r for r in layouts if r.house_id == house_id):
                old = [Spec(i, x["furniture_id"], x["floor"], x["layer"], x["x"], x["y"], x.get("rotation", 0))
                       for i, x in enumerate(row.data.get("items", []))]
                kept, _ = fit_legacy(old, template, catalog, rows)
                row.data = {**row.data, "items": [_layout_item(s) for s in kept],
                            "version": LAYOUT_VERSION, "template_id": template.id}
            db.commit()
            done += house_id in todo
        except Exception:
            db.rollback()
            logger.exception("Chưa chuyển được nhà %s sang nhà chia phòng, dữ liệu cũ giữ nguyên", house_id)
    return done, moved


def templates_view() -> dict[str, Any]:
    h = _data().housing
    return {"templates": [t.model_dump() for t in h.templates], "room_types": h.room_types,
            "fixture_types": {k: v.model_dump() for k, v in h.fixture_types.items()}}


def _upgrade_cost(current: HouseTemplate, target: HouseTemplate) -> int:
    if target.tier <= current.tier:
        raise GameError("NOT_AN_UPGRADE", "Chỉ có thể nâng cấp lên nhà lớn hơn.", 409)
    return max(0, target.price - math.floor(current.price * _data().housing.rules.upgrade_refund_ratio))


def upgrade_preview(db: Session, user: User, template_id: str) -> dict[str, Any]:
    """Nếu nâng lên mẫu này: mỗi món về phòng nào, món nào vào kho. Không ghi gì xuống DB."""
    character = character_service.get_character(db, user)
    house = _require_house(db, character.id)
    current, target = _template(house.template_id), _template(template_id)
    cost = _upgrade_cost(current, target)
    before = _specs(db, house.id)
    kept, stored = _fit(db, house, target)
    wall_rows, types = _data().housing.rules.wall_rows, _data().housing.room_types

    def where(s: Spec, t: HouseTemplate) -> str:
        room = room_of(s, t, wall_rows)
        if room is None:
            return "Sân vườn"
        name = room.name or types[room.type]["name"]
        return f"{name} · {t.floors[s.floor].name}" if len(t.floors) > 1 else name

    return {
        "template_id": target.id, "cost": cost, "furniture_limit": target.furniture_limit,
        "can_afford": character.coins >= cost, "level_ok": character.level >= target.required_level,
        "kept": [{"id": s.key, "furniture_id": s.furniture_id, "from": where(before[int(s.key)], current), "to": where(s, target)}
                 for s in kept],
        "stored": [{"id": s.key, "furniture_id": s.furniture_id, "from": where(s, current)} for s in stored],
    }


# ---------------- Lô đất & mua nhà ----------------
def lots(db: Session, user: User) -> dict[str, Any]:
    """Sảnh chính không còn lô đất bán nhà (nhà nằm trên đảo riêng). Giữ endpoint cho client cũ."""
    character_service.get_character(db, user)
    return {"lots": []}


def buy_house(db: Session, user: User, x: float, y: float, lot_index: int, template_id: str) -> dict[str, Any]:
    """Không còn mua nhà: mỗi người được tặng sẵn một căn trên đảo riêng."""
    raise GameError("HOUSE_INCLUDED", "Bạn đã có sẵn nhà trên đảo riêng rồi — đi thuyền về nhà nhé!", 409)


def upgrade_house(db: Session, user: User, x: float, y: float, template_id: str) -> dict[str, Any]:
    rules = _data().housing.rules
    ctx = begin_action(db, user, x, y, cooldown="housing", map_id=HOME_MAP)
    character = ctx.character
    house = _require_house(db, character.id, lock=True)
    current = _template(house.template_id)
    target = _template(template_id)
    cost = _upgrade_cost(current, target)
    dx, dy = door_point()
    if math.hypot(character.pos_x - dx, character.pos_y - dy) > rules.lot_reach_px:
        raise GameError("TOO_FAR", "Hãy đứng trước cửa nhà để nâng cấp.", 409)
    if character.level < target.required_level:
        raise GameError("LEVEL_TOO_LOW", f"{target.name} cần nhân vật cấp {target.required_level}.", 409)
    change_coins(db, character, -cost, "house_upgrade", ref=f"{current.id}->{target.id}")

    # Giữ nội thất (phòng cùng loại, vị trí tương đối); món nào không vừa nhà mới thì cất vào kho
    kept, stored = _fit(db, house, target)
    _apply_fit(db, house, target, kept, stored)
    db.commit()
    _notify_guests(house)
    return {
        "message": f"Đã nâng cấp lên {target.name} (trả {cost} xu)."
                   + (f" {len(stored)} món không vừa đã được cất vào kho." if stored else ""),
        "cost": cost,
        "moved_to_storage": len(stored),
        "house": house_view(db, house, character.id),
    }


# ---------------- Kho nội thất ----------------
def buy_furniture(db: Session, user: User, x: float, y: float, furniture_id: str, qty: int) -> dict[str, Any]:
    from app.services.shop_service import nearby_shop

    data = _data()
    fdef = data.furniture.by_id().get(furniture_id)
    if fdef is None:
        raise GameError("UNKNOWN_FURNITURE", "Món đồ không tồn tại.", 422)
    if fdef.found_only:
        raise GameError("NOT_FOR_SALE", f"{fdef.name} không bán, chỉ vớt được khi câu cá thôi.", 409)
    if not 1 <= qty <= 99:
        raise GameError("INVALID_QUANTITY", "Số lượng mỗi lần từ 1 đến 99.", 422)
    ctx = begin_action(db, user, x, y, cooldown="shop", map_id=HUB_MAP)
    character = ctx.character
    if nearby_shop(character, lambda s: s.sells_furniture) is None:
        raise GameError("NOT_NEAR_SHOP", "Hãy đứng trước cửa Xưởng Mộc để mua nội thất.", 409)
    if character.level < fdef.min_level:
        raise GameError("LEVEL_TOO_LOW", f"{fdef.name} cần nhân vật cấp {fdef.min_level}.", 409)
    storage = storage_map(db, character.id)
    if storage.get(furniture_id, 0) + qty > data.furniture.max_storage_per_item:
        raise GameError("STORAGE_FULL", f"Kho chỉ chứa tối đa {data.furniture.max_storage_per_item} món mỗi loại.", 409)
    total = fdef.price * qty
    change_coins(db, character, -total, "furniture_buy", ref=f"{furniture_id}x{qty}")
    storage[furniture_id] = storage.get(furniture_id, 0) + qty
    _write_storage(db, character.id, storage)
    notices = record(db, character.id, "furniture_bought", qty, tags={"furniture": furniture_id})
    db.commit()
    return {"message": f"Đã mua {qty} {fdef.name}, món đồ đã vào kho nội thất.", "storage": storage,
            "notifications": notices}


def my_house(db: Session, user: User) -> dict[str, Any]:
    character = character_service.get_character(db, user)
    house = _owned_house(db, character.id)
    if house is None:  # người chơi cũ chưa có nhà: tặng ngay
        house = ensure_house(db, character)
        db.commit()
    layouts = []
    if house is not None:
        for row in db.scalars(select(HouseLayout).where(HouseLayout.house_id == house.id).order_by(HouseLayout.slot)):
            layouts.append({"slot": row.slot, "name": row.name, "saved_at": row.saved_at.isoformat() + "Z",
                            "count": len(row.data.get("items", []))})
    return {
        "house": house_view(db, house, character.id) if house else None,
        "storage": storage_map(db, character.id),
        "layouts": layouts,
    }


_visits: set[tuple[int, int, str]] = set()
_visits_lock = threading.Lock()


def _first_visit_today(character_id: int, owner_id: int) -> bool:
    """Ngắm đảo hay thăm nhà của cùng một người chỉ tính một lần mỗi ngày (mở đi mở lại không cày được nhiệm vụ)."""
    day = clock.utcnow().date().isoformat()
    key = (character_id, owner_id, day)
    with _visits_lock:
        if key in _visits:
            return False
        if len(_visits) > 100_000:
            _visits.clear()
        _visits.add(key)
        return True


def view_house(db: Session, user: User, house_id: int) -> dict[str, Any]:
    character = character_service.get_character(db, user)
    house = _require_view(db, character.id, house_id)
    notices: list[dict[str, Any]] = []
    if house.owner_id != character.id and _first_visit_today(character.id, house.owner_id):
        from app.websocket.hub import hub

        notices = record(db, character.id, "house_visited", 1, tags={"house": str(house.id)})
        db.commit()
        hub.push({"type": "visitor", "name": character.name}, {house.owner_id})
    return {"house": house_view(db, house, character.id), "notifications": notices}


# ---------------- Lưu nội thất (một transaction) ----------------
def _validate_interior_settings(settings: dict[str, Any]) -> None:
    h = _data().housing
    if settings.get("floor_style") is not None and settings["floor_style"] not in {s.id for s in h.floor_styles}:
        raise GameError("INVALID_STYLE", "Kiểu sàn không hợp lệ.", 422)
    if settings.get("wallpaper") is not None and settings["wallpaper"] not in {s.id for s in h.wallpapers}:
        raise GameError("INVALID_STYLE", "Giấy dán tường không hợp lệ.", 422)
    if settings.get("lighting") is not None and settings["lighting"] not in {s.id for s in h.lighting}:
        raise GameError("INVALID_STYLE", "Kiểu ánh sáng không hợp lệ.", 422)


def _save_skins(db: Session, house: House, template: HouseTemplate, skins: dict[str, str]) -> None:
    fixtures, types = template.fixtures(), _data().housing.fixture_types
    for fixture_id, skin in skins.items():
        if fixture_id not in fixtures:
            raise GameError("UNKNOWN_FIXTURE", "Nhà không có thiết bị này.", 422)
        if skin not in {s.id for s in types[fixtures[fixture_id][1].type].skins}:
            raise GameError("INVALID_STYLE", "Kiểu dáng thiết bị không hợp lệ.", 422)
        db.merge(HouseFixtureSkin(house_id=house.id, fixture_id=fixture_id, skin=skin))


def save_interior(db: Session, user: User, ops: list[dict[str, Any]], settings: dict[str, Any]) -> dict[str, Any]:
    """Áp dụng một loạt thao tác (đặt/di chuyển/xoay/cất/bán) + đổi sàn/tường/ánh sáng trong MỘT transaction."""
    data = _data()
    rules = data.housing.rules
    catalog = data.furniture.by_id()
    character = character_service.get_character(db, user)
    cooldowns.hit("housing", character.id)
    if any(op["op"] == "sell" for op in ops):
        db.refresh(character, with_for_update=True)  # có cộng xu: khóa nhân vật trước nhà như mọi hành động khác
    if len(ops) > rules.max_ops_per_save:
        raise GameError("TOO_MANY_OPS", f"Mỗi lần lưu tối đa {rules.max_ops_per_save} thao tác.", 422)
    _validate_interior_settings(settings)
    from app.services.storage_service import sync_containers

    house = _require_house(db, character.id, lock=True)
    template = _template(house.template_id)
    original = _specs(db, house.id)
    specs: dict[int | str, Spec] = dict(original)
    storage = storage_map(db, character.id)
    sold: list[str] = []

    def fail(code: str, message: str, index: int) -> GameError:
        return GameError(code, f"Thao tác #{index + 1}: {message}", 409, details={"op_index": index})

    try:
        for i, op in enumerate(ops):
            kind = op["op"]
            if kind == "place":
                temp = op.get("temp_id")
                fid = op.get("furniture_id")
                if not isinstance(temp, str) or not temp or temp in specs:
                    raise fail("BAD_TEMP_ID", "Mã tạm của món mới không hợp lệ.", i)
                fdef = catalog.get(fid or "")
                if fdef is None:
                    raise fail("UNKNOWN_FURNITURE", "Món đồ không tồn tại.", i)
                if fdef.placement == "garden":
                    raise fail("WRONG_LAYER", f"{fdef.name} chỉ đặt được ngoài vườn.", i)
                if storage.get(fdef.id, 0) < 1:
                    raise fail("NOT_OWNED", f"Kho không còn {fdef.name}.", i)
                storage[fdef.id] -= 1
                specs[temp] = Spec(temp, fdef.id, op["floor"], op["layer"], op["x"], op["y"], op["rotation"])
            elif kind == "sell":
                fdef = catalog.get(op.get("furniture_id") or "")
                if fdef is None:
                    raise fail("UNKNOWN_FURNITURE", "Món đồ không tồn tại.", i)
                if storage.get(fdef.id, 0) < 1:
                    raise fail("NOT_OWNED", f"Kho không còn {fdef.name}.", i)
                storage[fdef.id] -= 1
                sold.append(fdef.id)
            elif kind in ("move", "store"):
                key = op.get("id")
                if isinstance(key, str) and key.removeprefix("fx:") in template.fixtures():
                    raise fail("FIXTURE_LOCKED", "Thiết bị cố định của nhà, không dời hay cất được (chỉ đổi kiểu dáng).", i)
                if key not in specs or specs[key].layer == "garden":
                    raise fail("UNKNOWN_PLACED", "Không tìm thấy món đồ đã đặt.", i)
                cur = specs[key]
                if kind == "store":
                    storage[cur.furniture_id] = storage.get(cur.furniture_id, 0) + 1
                    del specs[key]
                else:
                    specs[key] = Spec(key, cur.furniture_id, op["floor"], op["layer"], op["x"], op["y"], op["rotation"])
            else:
                raise fail("BAD_OP", "Loại thao tác không hợp lệ.", i)

        validate_layout(specs.values(), template, catalog, rules.wall_rows)
    except LayoutError as err:
        db.rollback()
        raise GameError(err.code, err.message, 409, details={"key": err.key}) from err
    except GameError:
        db.rollback()
        raise

    # Mọi thứ hợp lệ → ghi xuống DB trong cùng transaction
    try:
        new_ids: dict[str, int] = {}
        for fid in sold:
            change_coins(db, character, math.floor(catalog[fid].price * rules.furniture_sell_ratio), "furniture_sell", ref=fid)
        rows = {r.id: r for r in db.scalars(select(PlacedFurniture).where(PlacedFurniture.house_id == house.id))}
        for pid, row in rows.items():
            spec = specs.get(pid)
            if spec is None:
                db.delete(row)
            elif spec != original[pid]:
                _move_row(row, spec, template)
        temps = []
        for key, spec in specs.items():
            if isinstance(key, str):
                row = _new_row(house.id, spec, template)
                db.add(row)
                temps.append((key, row))
        _write_storage(db, character.id, storage)
        for field in ("floor_style", "wallpaper", "lighting", "lights_on"):
            if settings.get(field) is not None:
                setattr(house, field, settings[field])
        _save_skins(db, house, template, settings.get("fixtures") or {})
        db.flush()
        new_ids = {key: row.id for key, row in temps}
        sync_containers(db, house.id)
        recompute_beauty(db, house, list(specs.values()))
        notices = record_max(db, character.id, "beauty_max", house.beauty_score)
        db.commit()
        _notify_guests(house)
    except Exception:
        db.rollback()
        raise
    return {
        "message": "Đã lưu cách bài trí ngôi nhà!",
        "notifications": notices,
        "id_map": new_ids,
        "house": house_view(db, house, character.id),
        "storage": storage_map(db, character.id),
    }


# ---------------- Ngoại thất & vườn ----------------
def _clean_sign(text: str) -> str:
    max_len = _data().housing.rules.sign_max_length
    clean = " ".join(unicodedata.normalize("NFC", text).split())
    if len(clean) > max_len:
        raise GameError("SIGN_TOO_LONG", f"Biển tên tối đa {max_len} ký tự.", 422)
    if not _SIGN_ALLOWED.match(clean):
        raise GameError("SIGN_INVALID", "Biển tên chỉ gồm chữ, số, khoảng trắng và ! ? . , ' - ♥", 422)
    return clean


def save_exterior(db: Session, user: User, x: float, y: float, payload: dict[str, Any]) -> dict[str, Any]:
    data = _data()
    h = data.housing
    ctx = begin_action(db, user, x, y, cooldown="housing", map_id=HOME_MAP)
    character = ctx.character
    house = _require_house(db, character.id, lock=True)
    template = _template(house.template_id)
    lx, ly, lw, lh = lot_rect_px()
    if distance_to_rect(character.pos_x, character.pos_y, lx, ly, lw, lh) > h.rules.lot_reach_px:
        raise GameError("TOO_FAR", "Hãy đứng gần nhà để trang trí bên ngoài.", 409)

    wall = payload["wall_color"].lower()
    roof = payload["roof_color"].lower()
    if wall not in {c.hex.lower() for c in h.wall_colors} or roof not in {c.hex.lower() for c in h.roof_colors}:
        raise GameError("INVALID_STYLE", "Màu tường/mái không có trong bảng màu.", 422)
    if payload["fence_style"] not in {s.id for s in h.fence_styles}:
        raise GameError("INVALID_STYLE", "Kiểu hàng rào không hợp lệ.", 422)
    if payload["mailbox_style"] not in {s.id for s in h.mailbox_styles}:
        raise GameError("INVALID_STYLE", "Kiểu hộp thư không hợp lệ.", 422)
    sign = _clean_sign(payload.get("sign_text", ""))
    garden: list[str | None] = payload.get("garden", [])
    if len(garden) > template.garden_slots:
        raise GameError("GARDEN_SLOT", f"{template.name} chỉ có {template.garden_slots} ô vườn.", 422)
    garden = garden + [None] * (template.garden_slots - len(garden))

    catalog = data.furniture.by_id()
    specs = _specs(db, house.id)
    storage = storage_map(db, character.id)
    current = {s.x: s for s in specs.values() if s.layer == "garden"}
    to_delete: list[int] = []
    to_add: list[tuple[int, str]] = []
    for slot, fid in enumerate(garden):
        cur = current.get(slot)
        if cur is not None and cur.furniture_id == fid:
            continue
        if cur is not None:
            storage[cur.furniture_id] = storage.get(cur.furniture_id, 0) + 1
            to_delete.append(int(cur.key))
            del specs[cur.key]
        if fid:
            fdef = catalog.get(fid)
            if fdef is None or fdef.placement != "garden":
                db.rollback()
                raise GameError("WRONG_LAYER", "Chỉ đồ sân vườn mới đặt được ngoài vườn.", 422)
            if storage.get(fid, 0) < 1:
                db.rollback()
                raise GameError("NOT_OWNED", f"Kho không còn {fdef.name}.", 409)
            storage[fid] -= 1
            to_add.append((slot, fid))
            specs[f"g{slot}"] = Spec(f"g{slot}", fid, 0, "garden", slot, 0, 0)
    try:
        validate_layout(specs.values(), template, catalog, h.rules.wall_rows)
    except LayoutError as err:
        db.rollback()
        raise GameError(err.code, err.message, 409) from err

    for pid in to_delete:
        db.execute(delete(PlacedFurniture).where(PlacedFurniture.id == pid))
    for slot, fid in to_add:
        db.add(PlacedFurniture(house_id=house.id, furniture_id=fid, floor=0, layer="garden", x=slot, y=0, rotation=0))
    _write_storage(db, character.id, storage)
    house.wall_color, house.roof_color = wall, roof
    house.fence_style, house.mailbox_style, house.sign_text = payload["fence_style"], payload["mailbox_style"], sign
    recompute_beauty(db, house, list(specs.values()))
    notices = record_max(db, character.id, "beauty_max", house.beauty_score)
    db.commit()
    return {"message": "Ngôi nhà đã khoác áo mới!", "house": house_view(db, house, character.id),
            "storage": storage_map(db, character.id), "notifications": notices}


def set_access(db: Session, user: User, access: str) -> dict[str, Any]:
    if access not in {a.id for a in _data().housing.access_levels}:
        raise GameError("INVALID_ACCESS", "Quyền truy cập không hợp lệ.", 422)
    character = character_service.get_character(db, user)
    house = _require_house(db, character.id, lock=True)
    house.access = access
    db.commit()
    _evict_guests(db, house)
    name = next(a.name for a in _data().housing.access_levels if a.id == access)
    return {"message": f"Nhà của bạn giờ ở chế độ: {name}.", "access": access}


# ---------------- Bố cục (slot) ----------------
def _check_slot(slot: int) -> None:
    if not 1 <= slot <= _data().housing.rules.layout_slots:
        raise GameError("BAD_SLOT", f"Chỉ có slot 1 đến {_data().housing.rules.layout_slots}.", 422)


def _layout_item(s: Spec) -> dict[str, Any]:
    return {"furniture_id": s.furniture_id, "floor": s.floor, "layer": s.layer, "x": s.x, "y": s.y, "rotation": s.rotation}


def save_layout(db: Session, user: User, slot: int, name: str) -> dict[str, Any]:
    _check_slot(slot)
    character = character_service.get_character(db, user)
    house = _require_house(db, character.id)
    clean = " ".join(name.split())[:40] or f"Bố cục {slot}"
    items = [_layout_item(s) for s in _specs(db, house.id).values() if s.layer != "garden"]
    payload = {"version": LAYOUT_VERSION, "template_id": house.template_id, "items": items,
               "floor_style": house.floor_style, "wallpaper": house.wallpaper, "lighting": house.lighting}
    row = db.scalar(select(HouseLayout).where(HouseLayout.house_id == house.id, HouseLayout.slot == slot))
    if row is None:
        db.add(HouseLayout(house_id=house.id, slot=slot, name=clean, data=payload, saved_at=clock.utcnow()))
    else:
        row.name, row.data, row.saved_at = clean, payload, clock.utcnow()
    db.commit()
    return {"message": f"Đã lưu bố cục vào slot {slot}: {clean}.", "slot": slot}


def load_layout(db: Session, user: User, slot: int) -> dict[str, Any]:
    """Cất toàn bộ nội thất vào kho rồi bày lại theo bố cục; món thiếu/không vừa thì bỏ qua. Một transaction."""
    from app.services.storage_service import sync_containers

    _check_slot(slot)
    data = _data()
    catalog = data.furniture.by_id()
    character = character_service.get_character(db, user)
    cooldowns.hit("housing", character.id)
    house = _require_house(db, character.id, lock=True)
    template = _template(house.template_id)
    row = db.scalar(select(HouseLayout).where(HouseLayout.house_id == house.id, HouseLayout.slot == slot))
    if row is None:
        raise GameError("EMPTY_SLOT", "Slot này chưa có bố cục nào.", 404)

    specs = _specs(db, house.id)
    storage = storage_map(db, character.id)
    garden = [s for s in specs.values() if s.layer == "garden"]
    for s in specs.values():
        if s.layer != "garden":
            storage[s.furniture_id] = storage.get(s.furniture_id, 0) + 1
    items = row.data.get("items", [])
    wanted: list[Spec] = []
    for i, item in enumerate(items):
        fid = item.get("furniture_id")
        if storage.get(fid, 0) > 0:
            storage[fid] -= 1
            wanted.append(Spec(f"l{i:04}", fid, item["floor"], item["layer"], item["x"], item["y"], item.get("rotation", 0)))
    # Bố cục lưu từ mẫu nhà khác thì dời sang phòng tương ứng; món không vừa trả về kho
    saved_in = data.housing.template(row.data.get("template_id") or "") or template
    kept, unfit = fit_to_template(wanted, saved_in, template, catalog, data.housing.rules.wall_rows)
    for s in unfit:
        storage[s.furniture_id] += 1
    skipped = len(items) - len(kept)
    kept += garden

    try:
        db.execute(delete(PlacedFurniture).where(PlacedFurniture.house_id == house.id, PlacedFurniture.layer != "garden"))
        for s in kept:
            if s.layer != "garden":
                db.add(_new_row(house.id, s, template))
        _write_storage(db, character.id, storage)
        for field in ("floor_style", "wallpaper", "lighting"):
            if row.data.get(field):
                setattr(house, field, row.data[field])
        sync_containers(db, house.id)
        recompute_beauty(db, house)
        db.commit()
        _notify_guests(house)
    except Exception:
        db.rollback()
        raise
    msg = f"Đã bày nhà theo bố cục “{row.name}”."
    if skipped:
        msg += f" {skipped} món không có trong kho hoặc không vừa nên được bỏ qua."
    return {"message": msg, "skipped": skipped, "house": house_view(db, house, character.id),
            "storage": storage_map(db, character.id)}


# ---------------- Lưu bút & thích ----------------
def guestbook(db: Session, user: User, house_id: int) -> dict[str, Any]:
    character = character_service.get_character(db, user)
    house = _require_view(db, character.id, house_id)
    size = _data().housing.rules.guestbook_page_size
    rows = db.execute(
        select(GuestbookEntry, Character.name)
        .join(Character, Character.id == GuestbookEntry.author_id)
        .where(GuestbookEntry.house_id == house.id)
        .order_by(GuestbookEntry.created_at.desc(), GuestbookEntry.id.desc())
        .limit(size)
    ).all()
    return {"entries": [
        {"id": e.id, "author": name, "message": e.message, "created_at": e.created_at.isoformat() + "Z",
         "can_delete": e.author_id == character.id or house.owner_id == character.id}
        for e, name in rows
    ]}


def post_guestbook(db: Session, user: User, house_id: int, message: str) -> dict[str, Any]:
    character = character_service.get_character(db, user)
    house = _require_view(db, character.id, house_id)
    clean = " ".join(unicodedata.normalize("NFC", message).split())
    max_len = _data().housing.rules.guestbook_max_length
    if not 1 <= len(clean) <= max_len:
        raise GameError("MESSAGE_LENGTH", f"Lời nhắn dài từ 1 đến {max_len} ký tự.", 422)
    chat = _data().realtime.chat
    clean = filter_text(clean, chat.banned_words, chat.replacement)[0][:max_len]
    cooldowns.hit("guestbook", character.id)
    db.add(GuestbookEntry(house_id=house.id, author_id=character.id, message=clean, created_at=clock.utcnow()))
    db.commit()
    return {"message": "Đã để lại lời nhắn!", **guestbook(db, user, house_id)}


def delete_guestbook(db: Session, user: User, entry_id: int) -> dict[str, Any]:
    character = character_service.get_character(db, user)
    entry = db.get(GuestbookEntry, entry_id)
    if entry is None:
        raise GameError("NOT_FOUND", "Không tìm thấy lời nhắn.", 404)
    house = db.get(House, entry.house_id)
    if entry.author_id != character.id and (house is None or house.owner_id != character.id):
        raise GameError("FORBIDDEN", "Bạn không thể xóa lời nhắn này.", 403)
    db.delete(entry)
    db.commit()
    return {"message": "Đã xóa lời nhắn."}


def set_like(db: Session, user: User, house_id: int, liked: bool) -> dict[str, Any]:
    character = character_service.get_character(db, user)
    house = _require_view(db, character.id, house_id)
    if house.owner_id == character.id:
        raise GameError("OWN_HOUSE", "Không thể tự thích nhà của mình đâu nhé!", 409)
    row = db.get(HouseLike, (house.id, character.id))
    if liked and row is None:
        db.add(HouseLike(house_id=house.id, character_id=character.id, created_at=clock.utcnow()))
    elif not liked and row is not None:
        db.delete(row)
    db.commit()
    return {"liked": liked, "likes": _likes(db, house.id)}


# ---------------- Bạn bè (tối giản, phục vụ quyền "chỉ bạn bè") ----------------
def visit_info(db: Session, viewer_id: int, owner_id: int) -> dict[str, Any] | None:
    """Nhà của một người và mình có vào được không (None nếu người đó chưa có nhà)."""
    house = _owned_house(db, owner_id)
    return {"id": house.id, "can_visit": can_view(db, viewer_id, house)} if house else None


def friends(db: Session, user: User) -> dict[str, Any]:
    from app.websocket.hub import hub

    me = character_service.get_character(db, user)
    rows = list(db.scalars(select(Friendship).where(or_(Friendship.requester_id == me.id, Friendship.addressee_id == me.id))))
    ids = {i for f in rows for i in (f.requester_id, f.addressee_id)}
    names = {c.id: c.name for c in db.scalars(select(Character).where(Character.id.in_(ids)))}
    houses = {h.owner_id: h for h in db.scalars(select(House).where(House.owner_id.in_(ids)).order_by(House.id.desc()))}
    out: dict[str, list[dict[str, Any]]] = {"friends": [], "incoming": [], "outgoing": []}
    for f in rows:
        other = f.addressee_id if f.requester_id == me.id else f.requester_id
        entry = {"request_id": f.id, "character_id": other, "name": names.get(other, "?")}
        if f.status == "accepted":
            house = houses.get(other)
            out["friends"].append(entry | {
                "online": other in hub.peers,
                "house": {"id": house.id, "can_visit": house.access != "private"} if house else None,
            })
        elif f.addressee_id == me.id:
            out["incoming"].append(entry)
        else:
            out["outgoing"].append(entry)
    return out


def request_friend(db: Session, user: User, name: str) -> dict[str, Any]:
    me = character_service.get_character(db, user)
    other = db.scalar(select(Character).where(Character.name_key == " ".join(name.split()).casefold()))
    if other is None:
        raise GameError("NOT_FOUND", "Không tìm thấy cư dân có tên này.", 404)
    if other.id == me.id:
        raise GameError("SELF", "Bạn không thể kết bạn với chính mình.", 409)
    existing = db.scalar(select(Friendship).where(or_(
        (Friendship.requester_id == me.id) & (Friendship.addressee_id == other.id),
        (Friendship.requester_id == other.id) & (Friendship.addressee_id == me.id),
    )))
    if existing is not None:
        if existing.status == "pending" and existing.addressee_id == me.id:
            existing.status, existing.responded_at = "accepted", clock.utcnow()
            db.commit()
            return {"message": f"Bạn và {other.name} đã là bạn bè!"}
        raise GameError("ALREADY", "Đã có lời mời hoặc hai bạn đã là bạn bè.", 409)
    db.add(Friendship(requester_id=me.id, addressee_id=other.id, status="pending", created_at=clock.utcnow()))
    db.commit()
    return {"message": f"Đã gửi lời mời kết bạn tới {other.name}."}


def accept_friend(db: Session, user: User, request_id: int) -> dict[str, Any]:
    me = character_service.get_character(db, user)
    f = db.get(Friendship, request_id)
    if f is None or f.addressee_id != me.id or f.status != "pending":
        raise GameError("NOT_FOUND", "Không tìm thấy lời mời kết bạn.", 404)
    f.status, f.responded_at = "accepted", clock.utcnow()
    db.commit()
    return {"message": "Đã chấp nhận lời mời kết bạn!"}


def remove_friend(db: Session, user: User, character_id: int) -> dict[str, Any]:
    me = character_service.get_character(db, user)
    db.execute(delete(Friendship).where(or_(
        (Friendship.requester_id == me.id) & (Friendship.addressee_id == character_id),
        (Friendship.requester_id == character_id) & (Friendship.addressee_id == me.id),
    )))
    db.commit()
    for owner_id in (me.id, character_id):
        if house := _owned_house(db, owner_id):
            _evict_guests(db, house)
    return {"message": "Đã xóa khỏi danh sách bạn bè."}
