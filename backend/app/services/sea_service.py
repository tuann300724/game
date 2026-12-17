"""Ra khơi từ Cảng Hải Đăng: thời tiết biển, thuê/mua thuyền, chuyến đi, thả neo, về bến nhận cá.

Mỗi vùng biển là một bản đồ; lên thuyền là nhân vật chuyển sang bản đồ đó nên luật di chuyển, WebSocket và lưu vị trí dùng chung.
Chuyến đi tự kết thúc khi hết giờ hoặc gặp bão quá lâu (settle_trip): thuyền được kéo về cảng, đồ đạc còn nguyên.
"""
from __future__ import annotations

import math
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.orm import Session, object_session

from app.models import Boat, BoatTrip, Character, FishingSession, User, ZoneUnlock
from app.services import catch_service, clock
from app.services.environment import WeatherTimeline
from app.services.errors import GameError
from app.services.game_data import get_game_data
from app.services.inventory_service import add_item, bag_load, bag_room, change_coins, lock_character, sort_key
from app.services.progression import get_skills
from app.services.sea_config import BoatDef, SeaState, ZoneDef
from app.services.zone_service import fog_at, is_unlocked, spot_stock

ANCHOR_SLACK_PX = 48
END_MESSAGES = {
    "returned": "⚓ Đã về tới Cảng Hải Đăng.",
    "time_up": "⏰ Hết giờ chuyến đi, thuyền đã đưa bạn về cảng. Đồ đạc còn nguyên nhé.",
    "storm": "⛈️ Bão lớn quá, đội cứu hộ đã kéo thuyền về cảng an toàn. Bạn không mất món nào cả.",
}


# ---------- Thời tiết biển ----------
def state_at(t: datetime) -> SeaState:
    data = get_game_data()
    return data.sea.weather.state_of(WeatherTimeline(data.environment).variant_at(t).id)


def forecast(now: datetime) -> list[dict[str, Any]]:
    """Trạng thái biển lúc này và các khung giờ sắp tới, cho bảng dự báo ở cảng."""
    data = get_game_data()
    timeline = WeatherTimeline(data.environment)
    index = timeline.slot_index(now)
    out = []
    for i in range(data.environment.weather.forecast_slots + 1):
        start = now if i == 0 else timeline.slot_start(index + i)
        s = state_at(start)
        out.append({"from": start.isoformat() + "Z", "id": s.id, "name": s.name, "icon": s.icon, "wave": s.wave, "can_sail": s.can_sail})
    return out


def next_storm(now: datetime) -> datetime | None:
    """Lúc bão bắt đầu: now nếu đang bão, None nếu chưa thấy bão trong tầm dự báo."""
    hit = next((f for f in forecast(now) if not f["can_sail"]), None)
    return datetime.fromisoformat(hit["from"][:-1]) if hit else None


def _storm_since(trip: BoatTrip, now: datetime) -> datetime | None:
    """Chuyến này gặp bão từ lúc nào (None nếu trời còn đi được)."""
    if state_at(now).can_sail:
        return None
    timeline = WeatherTimeline(get_game_data().environment)
    index = timeline.slot_index(now)
    while timeline.slot_start(index) > trip.started_at and not state_at(timeline.slot_start(index - 1)).can_sail:
        index -= 1
    return max(trip.started_at, timeline.slot_start(index))


def exposure_at_sea(character: Character, now: datetime) -> tuple[float, float]:
    """(độ ướt, say sóng) tăng mỗi phút trên thuyền đang đi."""
    data = get_game_data()
    trip = active_trip(object_session(character), character.id)
    boat, zone = (data.sea.boat(trip.boat_id), data.zones.get(trip.zone_id)) if trip else (None, None)
    if boat is None or zone is None:
        return 0, 0
    s = state_at(now)
    return s.spray * boat.spray_mult, s.sway * boat.sway_mult * zone.sway


# ---------- Chuyến đi ----------
def active_trip(db: Session, character_id: int) -> BoatTrip | None:
    return db.scalar(select(BoatTrip).where(BoatTrip.character_id == character_id, BoatTrip.status == "active"))


def _waiting_hold(db: Session, character_id: int) -> BoatTrip | None:
    """Chuyến đã về mà cá trong thùng đá chưa nhận hết (phải nhận hết mới được đi tiếp nên chỉ có thể là chuyến cuối)."""
    last = db.scalar(select(BoatTrip).where(BoatTrip.character_id == character_id, BoatTrip.status != "active")
                     .order_by(BoatTrip.id.desc()).limit(1))
    return last if last and last.hold else None


def _hold_kg(trip: BoatTrip) -> float:
    return round(max(0.0, get_game_data().carry.measure(trip.hold)[0] + catch_service.extra_kg(object_session(trip), trip.character_id, "hold")), 2)


def _hold_out(trip: BoatTrip) -> dict[str, Any]:
    data = get_game_data()
    box = data.sea.ice_box(trip.ice_box)
    fish = catch_service.units(object_session(trip), trip.character_id, "hold")

    def value(code: str) -> int:
        """Giá cả nhóm: từng con theo cân nặng và độ tươi, con không có dòng riêng tính giá gốc."""
        known = fish.get(code, [])[:trip.hold[code]]
        return sum(u["value"] for u in known) + data.items[code].sell_price * (trip.hold[code] - len(known))

    return {
        "items": [{"item_code": c, "quantity": trip.hold[c], "value": value(c)} for c in sorted(trip.hold, key=sort_key)],
        "weight": _hold_kg(trip),
        "max_weight": box.hold_kg if box else 0,
    }


def trip_out(trip: BoatTrip, now: datetime) -> dict[str, Any]:
    rules = get_game_data().sea.weather
    since, storm = _storm_since(trip, now), next_storm(now)
    s = state_at(now)
    return {
        "id": trip.id, "zone": trip.zone_id, "boat": trip.boat_id, "rented": trip.rented, "ice_box": trip.ice_box,
        "started_at": trip.started_at.isoformat() + "Z", "ends_at": trip.ends_at.isoformat() + "Z",
        "anchor": None if trip.anchor_x is None else {"x": trip.anchor_x, "y": trip.anchor_y},
        "hold": _hold_out(trip),
        "sea": {"id": s.id, "name": s.name, "icon": s.icon, "wave": s.wave},
        # Bão sắp tới trong chuyến này, và lúc thuyền bị kéo về nếu cứ ở lại
        "storm_at": storm.isoformat() + "Z" if storm and storm < trip.ends_at else None,
        "tow_at": (since + timedelta(seconds=rules.storm_grace_seconds)).isoformat() + "Z" if since else None,
    }


def _cancel_casts(db: Session, character_id: int, now: datetime) -> None:
    """Lượt câu bỏ dở ở chỗ cũ không kéo được từ chỗ mới."""
    db.execute(update(FishingSession).where(FishingSession.character_id == character_id, FishingSession.status == "active")
               .values(status="cancelled", resolved_at=now), execution_options={"synchronize_session": False})


def close_trip(db: Session, character: Character, now: datetime, reason: str) -> bool:
    """Đưa nhân vật về bến cảng và khép chuyến đi (chưa commit). Cá trong thùng đá chờ ở cảng. Trả về có chuyến hay không."""
    data = get_game_data()
    # Điều kiện nằm trong câu UPDATE: bấm về bến trùng lúc server tự khép chuyến thì chỉ một bên được tính
    hit = db.execute(update(BoatTrip).where(BoatTrip.character_id == character.id, BoatTrip.status == "active")
                     .values(status=reason, ended_at=now, anchor_x=None, anchor_y=None))
    _cancel_casts(db, character.id, now)
    character.map_id = data.sea.harbor_map
    character.pos_x, character.pos_y = data.sea.return_point.x, data.sea.return_point.y
    character.pos_updated_at = now
    return hit.rowcount > 0


def _finish(db: Session, character: Character, reason: str) -> list[dict[str, Any]]:
    """Về bến: khép chuyến, tính nhiệm vụ, commit và cập nhật realtime."""
    from app.services.progress_service import record
    from app.websocket.hub import hub

    hub.freeze(character.id)
    try:
        now = clock.utcnow()  # sau khi ngưng nhận gói vị trí, nên luôn mới hơn mọi vị trí đang chờ ghi
        notices = record(db, character.id, "sea_trip", 1) if close_trip(db, character, now, reason) else []
        db.commit()
    except BaseException:
        hub.freeze(character.id, False)
        raise
    hub.teleport(character.id, character.map_id, character.pos_x, character.pos_y, now)
    return notices


def settle_trip(db: Session, character: Character) -> str | None:
    """Nhân vật đang ở biển: hết giờ hoặc gặp bão quá lâu thì đưa về cảng. Trả về lý do nếu chuyến vừa kết thúc."""
    from app.websocket.hub import hub

    now = clock.utcnow()
    trip = active_trip(db, character.id)
    reason = None
    if trip is None or now >= trip.ends_at:
        reason = "time_up"
    elif since := _storm_since(trip, now):
        if now >= since + timedelta(seconds=get_game_data().sea.weather.storm_grace_seconds):
            reason = "storm"
    if reason is None:
        return None
    notices = _finish(db, character, reason)
    hub.push({"type": "trip_ended", "reason": reason, "message": END_MESSAGES[reason]}, {character.id})
    if notices:
        hub.push({"type": "notify", "notifications": notices}, {character.id})
    return reason


# ---------- Ở cảng ----------
def _at_boat_house(db: Session, user: User, x: float, y: float) -> tuple[Character, datetime]:
    """Phải đứng ở Bến Thuê Thuyền hoặc đầu cầu tàu. Khóa nhân vật tới khi commit."""
    from app.services.interaction import begin_action

    data = get_game_data()
    sea = data.sea
    ctx = begin_action(db, user, x, y, cooldown="sea", map_id=sea.harbor_map)
    c = ctx.character
    points = [data.maps[sea.harbor_map].building_door(sea.boat_house), (sea.return_point.x, sea.return_point.y)]
    if min(math.dist((c.pos_x, c.pos_y), p) for p in points) > sea.boarding_reach_px:
        raise GameError("NOT_AT_PIER", "Hãy tới Bến Thuê Thuyền hoặc đầu cầu tàu nhé.", 409)
    lock_character(db, c.id)
    db.refresh(c)
    return c, ctx.now


def _sea_zone(zone_id: str) -> ZoneDef:
    zone = get_game_data().zones.get(zone_id)
    if zone is None or zone.kind != "sea":
        raise GameError("UNKNOWN_ZONE", "Không có vùng biển này.", 404)
    return zone


def _boat(boat_id: str) -> BoatDef:
    boat = get_game_data().sea.boat(boat_id)
    if boat is None:
        raise GameError("UNKNOWN_BOAT", "Không có loại thuyền này.", 404)
    return boat


def _zone_block(level: int, rod_level: int, zone: ZoneDef) -> tuple[str, str] | None:
    """Tay nghề hoặc cần câu chưa đủ để tới vùng này."""
    if level < zone.fishing_level:
        return "SKILL_TOO_LOW", f"{zone.name} cần Câu cá cấp {zone.fishing_level}, bạn đang cấp {level}."
    if rod_level < zone.min_rod_level:
        return "ROD_TOO_WEAK", f"{zone.name} cần dùng {get_game_data().fish.rod(zone.min_rod_level).name} trở lên."
    return None


def _weather_block(now: datetime, boat: BoatDef) -> tuple[str, str] | None:
    storm, s = next_storm(now), state_at(now)
    if storm is not None and storm <= now + timedelta(minutes=get_game_data().sea.weather.block_before_minutes):
        return "STORM", "Biển đang có bão, cảng không cho thuyền ra khơi. Xem bảng dự báo rồi quay lại sau nhé."
    if s.wave > boat.max_wave:
        return "WAVES_TOO_HIGH", f"Đang có {s.name.lower()}, {boat.name} không chịu nổi. Chọn thuyền lớn hơn nhé."
    return None


def board(db: Session, user: User) -> dict[str, Any]:
    """Quầy ở bến: dự báo, vùng biển, thuyền, thùng đá, cá chờ nhận, chuyến đang đi."""
    from app.services.character_service import get_character
    from app.services.vitals_service import snapshot

    data = get_game_data()
    character = get_character(db, user)
    stamina = snapshot(db, character)["stamina"]
    now = clock.utcnow()
    level = get_skills(db, character.id)["fishing"].level
    owned = set(db.scalars(select(Boat.boat_id).where(Boat.character_id == character.id)))
    trip, waiting = active_trip(db, character.id), _waiting_hold(db, character.id)
    zones = []
    for z in data.zones.zones:
        if z.kind == "sea":
            block = _zone_block(level, character.rod_level, z)
            zones.append({"id": z.id, "unlocked": is_unlocked(db, character.id, z), "level_ok": level >= z.fishing_level,
                          "blocked": block and block[1], "fog": fog_at(z.id, now)})
    boats = []
    for b in data.sea.boats:
        block = _weather_block(now, b)
        boats.append({"id": b.id, "owned": b.id in owned, "level_ok": level >= b.fishing_level, "blocked": block and block[1]})
    return {
        "forecast": forecast(now),
        "zones": zones,
        "boats": boats,
        "fishing_level": level,
        "stamina": stamina,
        "bag_weight": round(bag_load(db, character.id).weight, 2),
        "trip": trip_out(trip, now) if trip else None,
        "hold": _hold_out(waiting) if waiting else None,
    }


def trip_status(db: Session, user: User) -> dict[str, Any]:
    from app.services.character_service import get_character

    character = get_character(db, user)  # hết giờ / bão quá lâu thì chuyến kết thúc ngay ở đây
    trip, now = active_trip(db, character.id), clock.utcnow()
    return {"trip": trip_out(trip, now) if trip else None, "map_id": character.map_id,
            "spots": [{"id": s.id, "stock": spot_stock(db, character.id, s, now)}
                      for s in get_game_data().zones.fishing_spots if s.map == character.map_id]}


def unlock_zone(db: Session, user: User, x: float, y: float, zone_id: str) -> dict[str, Any]:
    zone = _sea_zone(zone_id)
    character, now = _at_boat_house(db, user, x, y)
    if is_unlocked(db, character.id, zone):
        raise GameError("ZONE_UNLOCKED", f"Bạn có giấy phép ra {zone.name} rồi.", 409)
    if get_skills(db, character.id)["fishing"].level < zone.fishing_level:
        raise GameError("SKILL_TOO_LOW", f"Giấy phép ra {zone.name} cần Câu cá cấp {zone.fishing_level}.", 409)
    change_coins(db, character, -zone.unlock_price, "zone_unlock", ref=zone.id)
    db.add(ZoneUnlock(character_id=character.id, zone_id=zone.id, unlocked_at=now))
    db.commit()
    return {"message": f"🗺️ Đã mở {zone.name}!"}


def buy_boat(db: Session, user: User, x: float, y: float, boat_id: str) -> dict[str, Any]:
    boat = _boat(boat_id)
    character, now = _at_boat_house(db, user, x, y)
    if db.get(Boat, (character.id, boat.id)) is not None:
        raise GameError("BOAT_OWNED", f"Bạn có {boat.name} rồi.", 409)
    if get_skills(db, character.id)["fishing"].level < boat.fishing_level:
        raise GameError("SKILL_TOO_LOW", f"{boat.name} cần Câu cá cấp {boat.fishing_level}.", 409)
    change_coins(db, character, -boat.price, "boat_buy", ref=boat.id)
    db.add(Boat(character_id=character.id, boat_id=boat.id, bought_at=now))
    db.commit()
    return {"message": f"⛵ {boat.name} giờ là của bạn!"}


def start_trip(db: Session, user: User, x: float, y: float, zone_id: str, boat_id: str, ice_id: str) -> dict[str, Any]:
    from app.services.vitals_service import spend_flat
    from app.websocket.hub import hub

    data = get_game_data()
    zone, boat, box = _sea_zone(zone_id), _boat(boat_id), data.sea.ice_box(ice_id)
    if box is None:
        raise GameError("UNKNOWN_ICE_BOX", "Không có loại thùng đá này.", 404)
    character, now = _at_boat_house(db, user, x, y)
    if active_trip(db, character.id) is not None:
        raise GameError("ON_TRIP", "Bạn đang có một chuyến chưa về bến.", 409)
    if _waiting_hold(db, character.id) is not None:
        raise GameError("HOLD_WAITING", "Thùng đá ở cảng còn cá chuyến trước, nhận hết rồi hãy đi tiếp nhé.", 409)
    if not is_unlocked(db, character.id, zone):
        raise GameError("ZONE_LOCKED", f"Bạn chưa có giấy phép ra {zone.name}.", 403)
    level = get_skills(db, character.id)["fishing"].level
    block = _zone_block(level, character.rod_level, zone)
    if block is None and boat.tier < zone.min_boat_tier:
        block = "BOAT_TOO_SMALL", f"{boat.name} không đi nổi tới {zone.name}."
    if block is None and level < boat.fishing_level:
        block = "SKILL_TOO_LOW", f"{boat.name} cần Câu cá cấp {boat.fishing_level}."
    block = block or _weather_block(now, boat)
    if block:
        raise GameError(block[0], block[1], 409)
    cargo = bag_load(db, character.id).weight + box.weight_kg
    if cargo > boat.cargo_kg:
        raise GameError("TOO_HEAVY", f"Bạn mang {cargo:.1f} kg, {boat.name} chỉ chở được {boat.cargo_kg:g} kg. Cất bớt đồ nhé.", 409)
    owned = db.get(Boat, (character.id, boat.id)) is not None
    fare = boat.fuel if owned else boat.rent
    if character.coins < fare + box.price:
        raise GameError("NOT_ENOUGH_COINS", "Bạn không đủ xu.", 409, details={"need": fare + box.price, "have": character.coins})
    spend_flat(db, character, zone.stamina, data.sea.min_stamina_left,
               f"Ra {zone.name} tốn {zone.stamina:g} thể lực mà bạn mệt quá rồi. Nghỉ hoặc ăn chút gì đã nhé.")
    if fare:
        change_coins(db, character, -fare, "boat_fuel" if owned else "boat_rent", ref=f"{boat.id}:{zone.id}")
    if box.price:
        change_coins(db, character, -box.price, "ice_box", ref=box.id)
    start = data.maps[zone.id].arrival
    hub.freeze(character.id)
    try:
        now = clock.utcnow()
        trip = BoatTrip(character_id=character.id, zone_id=zone.id, boat_id=boat.id, rented=not owned, ice_box=box.id,
                        cost=fare + box.price, status="active", started_at=now, ends_at=now + timedelta(minutes=zone.minutes), hold={})
        db.add(trip)
        _cancel_casts(db, character.id, now)
        character.map_id = zone.id
        character.pos_x, character.pos_y, character.pos_updated_at = start.x, start.y, now
        db.commit()
    except BaseException:
        hub.freeze(character.id, False)
        raise
    hub.teleport(character.id, zone.id, start.x, start.y, now, boat=boat.id)
    return {"message": f"⛵ Nhổ neo ra {zone.name}! Chuyến đi dài {zone.minutes:g} phút.", "map_id": zone.id, "trip": trip_out(trip, now)}


# ---------- Trên biển ----------
def _on_trip(db: Session, user: User) -> tuple[Character, BoatTrip]:
    from app.services.character_service import get_character

    character = get_character(db, user)
    trip = active_trip(db, character.id)
    if trip is None or character.map_id != trip.zone_id:
        raise GameError("NOT_AT_SEA", "Bạn không ở trên thuyền.", 409)
    return character, trip


def set_anchor(db: Session, user: User, x: float, y: float, down: bool) -> dict[str, Any]:
    """Thả neo (đứng yên để câu) hoặc kéo neo lên đi tiếp."""
    from app.services.interaction import begin_action

    _, trip = _on_trip(db, user)
    c = begin_action(db, user, x, y, cooldown="sea").character
    trip.anchor_x, trip.anchor_y = (c.pos_x, c.pos_y) if down else (None, None)
    db.commit()
    return {"message": "⚓ Đã thả neo, quăng cần thôi!" if down else "Đã kéo neo.", "trip": trip_out(trip, clock.utcnow())}


def end_trip(db: Session, user: User) -> dict[str, Any]:
    character, _ = _on_trip(db, user)
    return {"notifications": _finish(db, character, "returned"), "message": END_MESSAGES["returned"]}


def require_fishing(db: Session, character: Character, now: datetime) -> BoatTrip:
    """Câu trên biển: đang có chuyến, trời chưa bão, đã thả neo và cần đủ tốt cho vùng này."""
    trip = active_trip(db, character.id)
    if trip is None:
        raise GameError("NOT_AT_SEA", "Chuyến đi đã kết thúc.", 409)
    if not state_at(now).can_sail:
        raise GameError("STORM", "Bão tới rồi, không câu được nữa. Quay về bến ngay nhé!", 409)
    if trip.anchor_x is None or math.dist((trip.anchor_x, trip.anchor_y), (character.pos_x, character.pos_y)) > ANCHOR_SLACK_PX:
        raise GameError("NOT_ANCHORED", "Thả neo rồi mới câu được nhé.", 409)
    zone = _sea_zone(trip.zone_id)
    if character.rod_level < zone.min_rod_level:
        raise GameError("ROD_TOO_WEAK", f"{zone.name} cần dùng {get_game_data().fish.rod(zone.min_rod_level).name} trở lên.", 409)
    return trip


def hold_room(trip: BoatTrip, kg: float) -> bool:
    """Thùng đá còn chỗ cho con cá nặng chừng này không."""
    box = get_game_data().sea.ice_box(trip.ice_box)
    return _hold_kg(trip) + kg <= (box.hold_kg if box else 0) + 1e-6


def stow(trip: BoatTrip, item_code: str) -> dict[str, Any]:
    """Cho một con cá vào thùng đá (chưa commit)."""
    trip.hold = {**trip.hold, item_code: trip.hold.get(item_code, 0) + 1}  # gán dict mới để SQLAlchemy thấy thay đổi
    return _hold_out(trip)


# ---------- Nhận cá ở cảng ----------
def claim_hold(db: Session, user: User, x: float, y: float, how: str) -> dict[str, Any]:
    """Cá trong thùng đá chuyến vừa về: bán hết, cất vào túi (vừa bao nhiêu lấy bấy nhiêu) hoặc gửi về kho ở nhà."""
    from app.services import storage_service
    from app.services.progress_service import record

    data = get_game_data()
    character, now = _at_boat_house(db, user, x, y)
    trip = _waiting_hold(db, character.id)
    if trip is None:
        raise GameError("HOLD_EMPTY", "Không còn cá nào chờ nhận ở cảng.", 409)
    goods, left, inventory, notices = dict(trip.hold), {}, [], []
    worth = _hold_out(trip)["items"]
    if how == "sell":
        total = 0
        for code, qty in goods.items():
            price = next(i["value"] for i in worth if i["item_code"] == code)
            catch_service.take(db, character.id, code, qty, "hold")
            change_coins(db, character, price, "shop_sell", ref=f"{code}x{qty}")
            notices += record(db, character.id, "item_sold", qty, tags={"category": "fish", "item": code})
            total += price
        notices += record(db, character.id, "coins_earned", total)
        message = f"Đã bán {sum(goods.values())} con cá, nhận {total} xu."
    elif how == "home":
        fee = storage_service.delivery_fee(goods)
        change_coins(db, character, -fee, "delivery_fee", ref=f"trip:{trip.id}")
        storage_service.deliver(db, character, goods)
        for code, qty in goods.items():
            catch_service.take(db, character.id, code, qty, "hold")
        message = f"🚚 Cá đã về kho ở nhà, phí giao {fee} xu."
    else:
        taken = 0
        for code, qty in goods.items():
            fit = min(qty, bag_room(db, character.id, code))
            # Túi tính theo khối lượng thật: bớt dần tới khi nhóm cá này vừa
            heavy = [u["kg"] for u in catch_service.units(db, character.id, "hold").get(code, [])]
            while fit and bag_load(db, character.id).weight + sum(heavy[:fit]) + data.carry.weights_kg[code] * max(0, fit - len(heavy)) \
                    > data.carry.backpack(character.bag_level).max_kg + 1e-6:
                fit -= 1
            if fit:
                quantity = add_item(db, character.id, code, fit)
                catch_service.move_to_bag(db, character.id, code, fit, now)
                inventory.append({"item_code": code, "quantity": quantity})
                taken += fit
            if qty > fit:
                left[code] = qty - fit
        if not taken:
            raise GameError("BAG_FULL", "Túi đầy rồi, bán bớt hoặc gửi cá về nhà nhé.", 409)
        message = f"Đã cất {taken} con vào túi." + (f" Còn {sum(left.values())} con chờ ở cảng." if left else "")
    trip.hold = left
    db.commit()
    return {"message": message, "inventory": inventory, "notifications": notices, "hold": _hold_out(trip) if left else None}
