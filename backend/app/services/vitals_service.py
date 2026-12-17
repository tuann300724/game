"""Sức khỏe nhân vật: tính theo timestamp trên server, lưu DB, áp vào hành động, thuốc, nghỉ ngơi, khám bệnh.

Mỗi lần cần số liệu, settle() đưa chỉ số từ last_tick_at tới hiện tại (luật ở vitals_sim.py, số liệu ở data/).
Client không bao giờ gửi chỉ số lên.
"""
from __future__ import annotations

import math
import random
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, NamedTuple

from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app.models import Character, CharacterVitals, House, PlacedFurniture, StatusEffect, User
from app.services import clock, vitals_sim as sim
from app.services.environment import WeatherTimeline, game_clock, season_at
from app.services.errors import GameError
from app.services.game_data import HOME_MAP, HUB_MAP, TOWN_MAPS, get_game_data
from app.services.inventory_service import BagLoad, bag_load, change_coins, quantity_of, remove_item
from app.services.progression import TOTAL, benefits, levels_of
from app.services.rate_limit import cooldowns

rng: random.Random = random.SystemRandom()

# Đọc chỉ số trong khoảng này kể từ lần tính trước thì khỏi tính lại
_FRESH_SECONDS = 0.5
_DOSE_HISTORY = timedelta(days=1)
FAINT_MESSAGE = "Bạn kiệt sức và ngất đi. Có người đã đưa bạn về chỗ an toàn."


@dataclass
class Settled:
    """Kết quả một lần tính: hàng DB + trạng thái mô phỏng + hoàn cảnh hiện tại."""

    row: CharacterVitals
    state: sim.State
    exposure: sim.Exposure
    air: sim.Air
    effects: list[StatusEffect]
    now: datetime
    load: BagLoad
    levels: dict[str, int]  # cấp Tổng và các kỹ năng
    faint_fee: int | None = None  # khác None nếu vừa ngất trong lần tính này


# ---------- Hoàn cảnh ----------
def air_at(t: datetime) -> sim.Air:
    cfg = get_game_data().environment
    timeline = WeatherTimeline(cfg)
    kind = timeline.variant_at(t)
    return sim.Air(season_at(t, cfg).id, game_clock(t, cfg).hour_float, timeline.weather_at(t), kind.temp, kind.wet)


def outdoor_temperature(now: datetime, map_id: str | None = None) -> float:
    """Nhiệt độ ngoài trời; ở thành phố và các khu mới cộng thêm chênh lệch của khu trước ga (climate.json → zone_offset)."""
    data = get_game_data()
    world = data.map(map_id) if map_id not in (None, HUB_MAP, HOME_MAP) else None
    zone = world.zone_at(world.arrival.x, world.arrival.y) if world else None
    return round(sim.ambient_temp(data.climate, air_at(now), sim.Exposure(zone=zone["id"] if zone else None)), 1)


def clothing(character: Character, effects: list[StatusEffect] = (), now: datetime | None = None,
             slots: dict[str, str] | None = None) -> sim.Gear:
    """Cộng chỉ số của trang phục đang mặc (hoặc bộ đang thử: slots) và miếng dán giữ nhiệt còn tác dụng."""
    data = get_game_data()
    cfg = data.character
    slots = slots or cfg.worn(character.gender, character.hair_style, character.outfit, character.look or {})
    worn = [o for o in (cfg.wear_option(slot, choice) for slot, choice in slots.items()) if o]
    warm = sum(o.insulation for o in worn)
    for e in effects:
        med = data.medicines.get(e.kind) if e.category == "buff" and now and e.ends_at and e.ends_at > now else None
        if med and med.buff:
            warm += med.buff.insulation
    return sim.Gear(warm, min(100.0, sum(o.waterproof for o in worn)), sum(o.breathability for o in worn))


def _peer(character_id: int) -> Any:
    from app.websocket.hub import hub

    return hub.peers.get(character_id)


def exposure_of(character: Character, row: CharacterVitals, now: datetime) -> sim.Exposure:
    """Đang ở ngoài trời, dưới hiên hay trong nhà; đang đi hay vừa lao động."""
    data = get_game_data()
    peer = _peer(character.id)
    working = row.last_work_at is not None and (now - row.last_work_at).total_seconds() <= data.vitals.work_heat_seconds
    moving = bool(peer and peer.moving)
    if peer and peer.on_balcony:
        return sim.Exposure("outdoor", None, moving, working)
    if (peer and (peer.indoors or peer.scene != "island")) or (peer is None and row.resting == "sleep"):
        return sim.Exposure("indoor", None, moving, working)
    map_id, x, y = (peer.map_id, peer.x, peer.y) if peer else (character.map_id, character.pos_x, character.pos_y)
    world = data.map(map_id) or data.home
    zone = world.zone_at(x, y)
    zone_id = zone["id"] if zone else None
    if data.zones.is_sea(map_id):
        from app.services.sea_service import exposure_at_sea

        soak, sway = exposure_at_sea(character, now)
        return sim.Exposure("outdoor", zone_id, moving, working, soak, sway)
    tile = world.tile_at(x, y)
    soak = world.tiles[tile].soak if tile else 0
    if map_id in TOWN_MAPS:
        doors = [world.building_door(b["name"]) for b in world.buildings]
    else:
        from app.services.house_service import door_point

        doors = [door_point()]
    near = any(d and math.hypot(x - d[0], y - d[1]) <= data.vitals.shelter_reach_px for d in doors)
    return sim.Exposure("shelter" if near and not soak else "outdoor", zone_id, moving, working, soak)


# ---------- Tính chỉ số ----------
def _claim(db: Session, character_id: int) -> CharacterVitals:
    """Khóa hàng chỉ số tới khi commit (UPDATE trước, đọc sau) để hai lượt tính không ghi đè nhau."""
    db.flush()
    hit = db.execute(
        update(CharacterVitals).where(CharacterVitals.character_id == character_id)
        .values(revision=CharacterVitals.revision + 1).execution_options(synchronize_session=False)
    )
    if not hit.rowcount:
        db.add(CharacterVitals(character_id=character_id, last_tick_at=clock.utcnow()))
        db.flush()
    return db.scalars(
        select(CharacterVitals).where(CharacterVitals.character_id == character_id).execution_options(populate_existing=True)
    ).one()


def _effects(db: Session, character_id: int, now: datetime) -> list[StatusEffect]:
    return list(db.scalars(
        select(StatusEffect).where(
            StatusEffect.character_id == character_id,
            StatusEffect.ends_at.is_(None) | (StatusEffect.ends_at > now),
        ).order_by(StatusEffect.id).execution_options(populate_existing=True)
    ))


def _state(row: CharacterVitals, effects: list[StatusEffect], load: BagLoad, levels: dict[str, int]) -> sim.State:
    data = get_game_data()
    known = {i.id for i in data.illnesses.illnesses}
    state = sim.State(row.stamina, row.health, row.body_temp, row.wetness, row.cold_minutes, row.resting, row.relaxed,
                      heavy=load.heavy, walk_less=benefits(TOTAL, levels[TOTAL])["walk_stamina_less"], seasick=row.seasick)
    for e in effects:
        if e.category == "illness" and e.kind in known:
            state.illnesses.append(sim.Illness(e.kind, e.severity, e.progress_minutes, e.untreated_minutes))
        elif e.category == "immune":
            state.immune_until = e.ends_at
        elif e.category == "buff":
            med = data.medicines.get(e.kind)
            if med and med.buff:
                state.illness_chance_mult *= med.buff.illness_chance_mult
                state.seasick_mult *= med.buff.seasick_mult
    return state


def _store(db: Session, s: Settled) -> None:
    """Ghi trạng thái mô phỏng xuống character_vitals và status_effects."""
    row, state, now = s.row, s.state, s.now
    row.stamina, row.health, row.wetness = (sim.clamp(v) for v in (state.stamina, state.health, state.wetness))
    row.body_temp, row.cold_minutes, row.resting = state.body_temp, state.cold_minutes, state.resting
    row.seasick = sim.clamp(state.seasick)
    rows = {e.kind: e for e in s.effects if e.category == "illness"}
    current = {i.kind: i for i in state.illnesses}
    for kind, e in rows.items():
        if kind not in current:
            e.ends_at = now
    for kind, ill in current.items():
        e = rows.get(kind)
        if e is None:
            e = StatusEffect(character_id=row.character_id, category="illness", kind=kind, started_at=now)
            db.add(e)
            s.effects.append(e)
        e.severity, e.progress_minutes, e.untreated_minutes = ill.severity, ill.minutes, ill.untreated
    if state.immune_until and state.immune_until > now:
        immune = next((e for e in s.effects if e.category == "immune"), None)
        if immune is None:
            immune = StatusEffect(character_id=row.character_id, category="immune", kind="immune", started_at=now)
            db.add(immune)
            s.effects.append(immune)
        immune.ends_at = state.immune_until
    s.effects = [e for e in s.effects if e.ends_at is None or e.ends_at > now]
    db.flush()


def settle(db: Session, character: Character) -> Settled:
    """Đưa chỉ số tới hiện tại. Chưa commit, trừ khi nhân vật ngất (xử lý xong và commit ngay)."""
    data = get_game_data()
    row = _claim(db, character.id)
    now = clock.utcnow()
    effects = _effects(db, character.id, now)
    peer = _peer(character.id)
    if peer and row.resting != "idle" and peer.rest_px > data.vitals.rest_break_px:
        row.resting = "idle"
    exposure = exposure_of(character, row, now)
    load = bag_load(db, character.id)
    levels = levels_of(db, character)
    state = _state(row, effects, load, levels)
    sim.advance(data, state, clothing(character, effects, now), exposure, air_at, row.last_tick_at, now, rng)
    row.last_tick_at = max(now, row.last_tick_at)
    s = Settled(row, state, exposure, air_at(now), effects, now, load, levels)
    if state.fainted:
        _faint(db, character, s)
    else:
        _store(db, s)
    return s


def _faint(db: Session, character: Character, s: Settled) -> None:
    """Ngất: tỉnh dậy ở nhà thuốc (nếu đang ở Sảnh hoặc thành phố) hoặc trước cửa nhà, mất phí nhỏ, giữ nguyên đồ."""
    from app.websocket.hub import hub

    data = get_game_data()
    rules, state = data.vitals.faint, s.state
    state.health, state.stamina = rules.health, max(state.stamina, rules.stamina)
    state.body_temp, state.wetness, state.cold_minutes, state.seasick = data.climate.body.normal, 0, 0, 0
    state.resting, state.fainted = "idle", False
    for ill in state.illnesses:
        ill.severity, ill.untreated = min(ill.severity, rules.max_illness_severity), 0
    _store(db, s)
    s.faint_fee = min(character.coins, data.vitals.relaxed.faint_fee if state.relaxed else rules.fee)
    if s.faint_fee:
        change_coins(db, character, -s.faint_fee, "faint_fee")
    if data.zones.is_sea(character.map_id):
        from app.services.sea_service import close_trip

        close_trip(db, character, s.now, "fainted")  # đội cứu hộ kéo thuyền về cảng, cá trong thùng đá còn nguyên
    door = None
    if character.map_id in TOWN_MAPS:
        shop = next((p for p in data.shops.shops if p.sells_medicine and data.shop_map(p) == character.map_id), None)
        here = data.maps[character.map_id]
        door = here.building_door(shop.building) if shop else (here.arrival.x, here.arrival.y)
    if door:
        character.pos_x, character.pos_y = door
    else:
        character.map_id = HOME_MAP
        character.pos_x, character.pos_y = data.home.spawn.x, data.home.spawn.y
    character.pos_updated_at = s.now
    db.commit()
    hub.teleport(character.id, character.map_id, character.pos_x, character.pos_y, s.now)
    s.exposure = exposure_of(character, s.row, s.now)


def settle_or_faint(db: Session, character: Character) -> Settled:
    """Như settle(), nhưng báo lỗi FAINTED để dừng hành động nếu nhân vật vừa ngất."""
    s = settle(db, character)
    if s.faint_fee is not None:
        raise GameError("FAINTED", FAINT_MESSAGE, 409, details={"fee": s.faint_fee})
    return s


# ---------- Dữ liệu gửi client ----------
def _emotion(state: sim.State, temp: float) -> str | None:
    data = get_game_data()
    moods = {data.illnesses.get(i.kind).emotion for i in state.illnesses if sim.symptomatic(data, i)}
    for mood in ("fever", "cough"):
        if mood in moods:
            return mood
    if temp < data.climate.body.cold_below:
        return "cold"
    return "tired" if state.stamina < data.vitals.stamina.low_below else None


def payload(s: Settled) -> dict[str, Any]:
    from app.websocket.hub import hub

    data = get_game_data()
    body, state = data.climate.body, s.state
    temp = sim.shown_temp(data, state)
    sick = [i for i in state.illnesses if sim.symptomatic(data, i)]
    active = {
        "sick": bool(sick),
        "incubating": len(sick) < len(state.illnesses),
        "cold": state.body_temp < body.cold_below,
        "hot": state.body_temp > body.hot_above,
        "wet": state.wetness >= data.climate.wetness.warn_above,
        "tired": state.stamina < data.vitals.stamina.low_below,
        "seasick": state.seasick >= data.sea.seasick.sick_above,
    }
    illnesses = []
    for i in sick:
        ill = data.illnesses.get(i.kind)
        illnesses.append({"id": i.kind, "name": ill.name, "stage": ill.stage(i.severity).name,
                          "severity": round(i.severity), "symptoms": ill.symptoms, "emotion": ill.emotion})
    out = {
        "stamina": round(state.stamina, 1),
        "health": round(state.health, 1),
        "body_temp": round(temp, 1),
        "temp_zone": "cold" if temp < body.cold_below else "hot" if temp > body.hot_above else "ok",
        "wetness": round(state.wetness),
        "seasick": round(state.seasick),
        "seasick_now": active["seasick"],
        "ambient": round(sim.ambient_temp(data.climate, s.air, s.exposure), 1),
        "place": s.exposure.place,
        "resting": state.resting,
        "relaxed": state.relaxed,
        "illnesses": illnesses,
        "emotion": _emotion(state, temp),
        "exhausted": state.stamina < data.vitals.stamina.exhausted_below,
        "speed_mult": sim.speed_mult(data, state),
        "work": {key: work_of(state, s.levels, key)._asdict() for key, act in data.stamina_costs.actions.items() if act.skill},
        "warnings": [{"id": k, "text": data.vitals.warnings[k]} for k, on in active.items() if on],
        "buffs": [{"id": e.kind, "ends_at": e.ends_at.isoformat() + "Z"} for e in s.effects if e.category == "buff" and e.ends_at],
        "load": {"name": s.load.name, "level": s.load.level, "weight": round(s.load.weight, 2), "max_weight": s.load.max_weight,
                 "slots": s.load.slots, "max_slots": s.load.max_slots, "heavy": s.load.heavy},
        "fainted": None if s.faint_fee is None else {"message": FAINT_MESSAGE, "fee": s.faint_fee},
    }
    hub.sync_vitals(s.row.character_id, out["speed_mult"], out["emotion"], s.load.heavy)
    return out


def snapshot(db: Session, character: Character) -> dict[str, Any]:
    """Chỉ số hiện tại để gửi client (tự commit). Vừa tính xong thì dùng lại, không khóa DB thêm lần nữa."""
    row = db.get(CharacterVitals, character.id)
    now = clock.utcnow()
    if row is not None and 0 <= (now - row.last_tick_at).total_seconds() < _FRESH_SECONDS:
        effects = _effects(db, character.id, now)
        load, levels = bag_load(db, character.id), levels_of(db, character)
        return payload(Settled(row, _state(row, effects, load, levels), exposure_of(character, row, now), air_at(now), effects, now,
                               load, levels))
    s = settle(db, character)
    db.commit()
    return payload(s)


# ---------- Hành động tốn thể lực ----------
class Work(NamedTuple):
    """Một lần làm việc lúc này: tốn bao nhiêu thể lực và bao nhiêu giây. Client hiện và chờ theo đúng hai số này."""

    cost: float
    seconds: float


def work_of(state: sim.State, levels: dict[str, int], action: str) -> Work:
    data = get_game_data()
    act = data.stamina_costs.actions[action]
    perks = benefits(act.skill, levels[act.skill]) if act.skill else {}
    base = data.actions.cooldowns_seconds[act.cooldown] if act.cooldown else 0
    return Work(round(act.cost * sim.stamina_mult(data, state) * (1 - perks.get("stamina_less", 0)), 4),
                round(base * sim.action_mult(data, state) * (1 - perks.get("action_faster", 0)), 3))


def spend_flat(db: Session, character: Character, amount: float, keep: float, message: str) -> None:
    """Trừ một lượng thể lực cố định (nhổ neo ra khơi). Sau khi trừ mà còn dưới keep thì từ chối."""
    s = settle_or_faint(db, character)
    if s.state.stamina - amount < keep:
        raise GameError("TOO_TIRED", message, 409, details={"need": amount + keep, "have": round(s.state.stamina, 1)})
    s.state.stamina -= amount
    s.state.resting = "idle"
    _store(db, s)


def spend(db: Session, character: Character, action: str) -> None:
    """Kiểm tra sức khỏe và trừ thể lực cho một hành động lao động. Gọi TRƯỚC khi thay đổi dữ liệu khác."""
    data = get_game_data()
    s = settle_or_faint(db, character)
    state = s.state
    if not state.relaxed or data.vitals.relaxed.block_actions:
        if state.stamina < data.vitals.stamina.exhausted_below:
            raise GameError("EXHAUSTED", "Bạn kiệt sức rồi, hãy ngồi nghỉ hoặc ăn chút gì đó nhé.", 409)
        for ill in state.illnesses:
            if sim.symptomatic(data, ill) and action in data.illnesses.get(ill.kind).stage(ill.severity).blocks:
                name = data.stamina_costs.actions[action].name.lower()
                raise GameError("TOO_SICK", f"Bạn đang {data.illnesses.get(ill.kind).name.lower()}, chưa {name} được đâu.", 409)
    work = work_of(state, s.levels, action)
    cooldown = data.stamina_costs.actions[action].cooldown
    if cooldown:
        cooldowns.scale(cooldown, character.id, work.seconds / data.actions.cooldowns_seconds[cooldown])
    state.stamina = sim.clamp(state.stamina - work.cost)
    state.resting = "idle"
    s.row.last_work_at = s.now
    _store(db, s)


# ---------- Ăn uống, sưởi ấm, nghỉ ngơi ----------
def _warm(state: sim.State, degrees: float) -> None:
    normal = get_game_data().climate.body.normal
    if state.body_temp < normal:
        state.body_temp = min(normal, state.body_temp + degrees)


def refresh(db: Session, character: Character, stamina: float, comfort_key: str) -> int:
    """Hồi thể lực; món/dịch vụ có trong illnesses.json → comforts còn làm ấm, khô người và đỡ bệnh."""
    s = settle_or_faint(db, character)
    gained = _comfort(s, stamina, get_game_data().illnesses.comforts.get(comfort_key))
    _store(db, s)
    return gained


def _comfort(s: Settled, stamina: float, comfort: Any) -> int:
    """Cộng thể lực; comfort (warmth, dry, relief) làm ấm, khô người, đỡ bệnh. Trả về thể lực hồi được."""
    before = s.state.stamina
    s.state.stamina = sim.clamp(before + stamina)
    if comfort:
        _warm(s.state, comfort.warmth)
        s.state.wetness = sim.clamp(s.state.wetness - comfort.dry)
        if comfort.relief:
            for ill in list(s.state.illnesses):
                sim.relieve(get_game_data(), s.state, ill, comfort.relief, s.now)
    return round(s.state.stamina - before)


def _device_wait(db: Session, s: Settled, kind: str, minutes: float) -> float:
    """Số giây còn phải chờ; 0 = dùng được và bắt đầu tính hồi mới (một dòng status_effects cho mỗi loại thiết bị)."""
    row = db.scalars(select(StatusEffect).where(
        StatusEffect.character_id == s.row.character_id, StatusEffect.category == "device", StatusEffect.kind == kind)).first()
    if row is None:
        row = StatusEffect(character_id=s.row.character_id, category="device", kind=kind)
        db.add(row)
    elif row.ends_at and row.ends_at > s.now:
        return (row.ends_at - s.now).total_seconds()
    row.started_at, row.ends_at = s.now, s.now + timedelta(minutes=minutes)
    return 0


def use_device(db: Session, character: Character, kind: str, name: str, use: Any, stamina: float) -> int:
    """Dùng thiết bị trong nhà (chưa commit). Chưa hồi xong thì báo lỗi kèm thời gian chờ."""
    s = settle_or_faint(db, character)
    wait = _device_wait(db, s, kind, use.cooldown_minutes)
    if wait:
        left = f"{math.ceil(wait / 60)} phút" if wait > 60 else f"{math.ceil(wait)} giây"
        raise GameError("DEVICE_COOLDOWN", f"{name} vừa dùng xong, chờ {left} nữa nhé.", 409,
                        details={"retry_after": math.ceil(wait)})
    gained = _comfort(s, stamina, use)
    _store(db, s)
    return gained


def rest(db: Session, character: Character, mode: str) -> dict[str, Any]:
    """Bắt đầu nghỉ (sit / sleep) hoặc đứng dậy (idle). Thể lực hồi dần theo thời gian nghỉ."""
    data = get_game_data()
    peer = _peer(character.id)
    if mode == "sleep":
        house_id = db.scalar(select(House.id).where(House.owner_id == character.id))
        if peer is not None:
            inside = peer.scene.startswith("house:")
            house_id = int(peer.scene.split(":", 1)[1]) if inside else None
        elif character.map_id != HOME_MAP:
            house_id = None
        beds = {f.id for f in data.furniture.items if f.interact == "sleep"}
        if house_id is None or db.scalar(select(PlacedFurniture.id).where(
            PlacedFurniture.house_id == house_id, PlacedFurniture.furniture_id.in_(beds)
        ).limit(1)) is None:
            raise GameError("NO_BED", "Cần có giường trong nhà mới ngủ được.", 409)
    s = settle_or_faint(db, character)
    if peer is not None:
        peer.rest_px = 0.0
        if mode != "idle":
            peer.moving = False
    s.state.resting = mode
    bed = data.housing.bed_use
    if mode == "sleep" and not _device_wait(db, s, "bed", bed.cooldown_minutes):
        _comfort(s, bed.stamina, bed)  # đặt lưng xuống là khỏe hơn ngay, rồi hồi nhanh dần khi ngủ
    _store(db, s)
    db.commit()
    return payload(s)


def set_relaxed(db: Session, character: Character, relaxed: bool) -> dict[str, Any]:
    s = settle(db, character)  # tính phần đã qua theo chế độ cũ rồi mới đổi
    s.row.relaxed = s.state.relaxed = relaxed
    db.commit()
    return payload(s)


# ---------- Thuốc và khám bệnh ----------
def use_medicine(db: Session, user: User, item_code: str) -> dict[str, Any]:
    from app.services.character_service import get_character

    data = get_game_data()
    item = data.items.get(item_code)
    med = data.medicines.get(item.ref_id) if item and item.category == "medicine" else None
    if med is None:
        raise GameError("NOT_MEDICINE", "Món này không phải là thuốc.", 422)
    character = get_character(db, user)
    cooldowns.hit("medicine", character.id)
    s = settle_or_faint(db, character)
    state, now = s.state, s.now
    if quantity_of(db, character.id, item_code) < 1:
        raise GameError("NOT_ENOUGH_ITEMS", f"Bạn không có {med.name}.", 409)

    doses = list(db.scalars(select(StatusEffect).where(
        StatusEffect.character_id == character.id, StatusEffect.category == "dose", StatusEffect.kind == med.id,
        StatusEffect.started_at > now - _DOSE_HISTORY,
    )))
    ready = max((d.ends_at for d in doses if d.ends_at), default=now)
    if ready > now:
        wait = math.ceil((ready - now).total_seconds() / 60)
        raise GameError("DOSE_TOO_SOON", f"Vừa dùng {med.name} xong, chờ {wait} phút nữa nhé.", 409,
                        details={"retry_after": math.ceil((ready - now).total_seconds())})
    if len(doses) >= med.max_per_day:
        raise GameError("DOSE_LIMIT", f"Hôm nay bạn đã dùng đủ {med.max_per_day} liều {med.name}.", 409)

    matched = [i for i in state.illnesses if i.kind in med.treats]
    sick = any(sim.symptomatic(data, i) for i in state.illnesses)
    other_use = med.always_usable or med.buff is not None or med.settles_seasick > 0
    if not matched and not sick and not other_use:
        raise GameError("NOT_SICK", f"Bạn đang khỏe, chưa cần {med.name} đâu.", 409)

    remaining = remove_item(db, character.id, item_code, 1)
    cured = [data.illnesses.get(i.kind).name.lower() for i in matched
             if sim.relieve(data, state, i, med.treats[i.kind], now)]
    state.stamina = sim.clamp(state.stamina + med.stamina)
    _warm(state, med.warmth)
    state.seasick = sim.clamp(state.seasick - med.settles_seasick)
    if med.buff:
        buff = next((e for e in s.effects if e.category == "buff" and e.kind == med.id), None)
        if buff is None:
            buff = StatusEffect(character_id=character.id, category="buff", kind=med.id, started_at=now)
            db.add(buff)
            s.effects.append(buff)
        buff.ends_at = now + timedelta(minutes=med.buff.minutes)
    db.add(StatusEffect(character_id=character.id, category="dose", kind=med.id, started_at=now,
                        ends_at=now + timedelta(minutes=med.interval_minutes)))
    # Dọn lịch sử cũ để bảng không phình mãi
    db.execute(delete(StatusEffect).where(
        StatusEffect.character_id == character.id, StatusEffect.ends_at < now - 2 * _DOSE_HISTORY
    ).execution_options(synchronize_session=False))
    _store(db, s)
    db.commit()

    if cured:
        message, effective = f"{med.name} có tác dụng, bạn đã khỏi {', '.join(cured)}!", True
    elif matched:
        message, effective = f"Đã dùng {med.name}, bạn thấy đỡ hơn nhiều.", True
    elif other_use:
        message, effective = f"Đã dùng {med.name}.", True
    else:
        message, effective = f"{med.name} không hợp với bệnh này nên chẳng có tác dụng. Hãy khám ở Nhà Thuốc nhé.", False
    return {"message": message, "effective": effective, "inventory": [{"item_code": item_code, "quantity": remaining}]}


def examine(db: Session, user: User, x: float, y: float) -> dict[str, Any]:
    """Dược sĩ khám: chẩn đoán (kể cả bệnh đang ủ) và gợi ý thuốc."""
    from app.services.interaction import begin_action
    from app.services.shop_service import require_shop_nearby

    data = get_game_data()
    character = begin_action(db, user, x, y, cooldown="shop").character
    require_shop_nearby(character, lambda shop: shop.sells_medicine)
    s = settle_or_faint(db, character)
    if data.medicines.exam_fee:
        change_coins(db, character, -data.medicines.exam_fee, "medical_exam")
    db.commit()
    diagnosis = []
    for i in s.state.illnesses:
        ill = data.illnesses.get(i.kind)
        showing = sim.symptomatic(data, i)
        meds = sorted((m for m in data.medicines.medicines if i.kind in m.treats), key=lambda m: -m.treats[i.kind])
        diagnosis.append({
            "id": ill.id, "name": ill.name, "incubating": not showing,
            "stage": ill.stage(i.severity).name if showing else "đang ủ bệnh",
            "symptoms": ill.symptoms, "recommended": [f"med_{m.id}" for m in meds],
        })
    if diagnosis:
        message = "Dược sĩ đã tìm ra bệnh và gợi ý thuốc cho bạn."
    else:
        message = "Bạn không có bệnh gì cả, cứ giữ ấm và nghỉ ngơi đều nhé!"
    return {"message": message, "diagnosis": diagnosis}
