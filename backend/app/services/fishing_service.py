"""Câu cá: quăng cần -> server hẹn giờ cá cắn -> client chơi minigame -> server kiểm tra thời gian và chọn loài cá.

Client KHÔNG bao giờ chọn loài cá: client chỉ báo "giữ được cá hay không";
server kiểm tra thời điểm báo có hợp lệ (sau lúc cá cắn, đủ lâu cho minigame, chưa quá hạn)
Loài cá, kích thước và cân nặng được chọn ngay lúc quăng (theo địa điểm, độ sâu của cần, mồi, giờ, mùa, thời tiết, sương mù,
bảo hiểm xui) rồi cất ở server: client chỉ nhận độ khó của ván chơi, không biết con gì đang cắn cho tới khi kéo lên.
"""
from __future__ import annotations

import random
import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.models import Character, CollectionEntry, FishingRecord, FishingSession, User
from app.services import catch_service, character_service, clock, contest_service, gear_service, sea_service, zone_service
from app.services.angling_config import TackleDef, TreasureDef
from app.services.environment import WeatherTimeline, game_clock, hour_in_ranges, season_at
from app.services.fishing_sim import TICK_HZ, MinigameParams, simulate
from app.services.errors import GameError
from app.services.game_data import HOME_MAP, BaitDef, FishConfig, FishDef, RodDef, WorldConfig, get_game_data
from app.services.interaction import begin_action, distance_to_rect
from app.services.inventory_service import add_item, bag_room, can_hold_fish, change_coins, lock_character, quantity_of, remove_item
from app.services.progression import benefits, levels_of, reward_work
from app.services.vitals_service import spend

# Nguồn ngẫu nhiên an toàn (không đoán trước được từ kết quả cũ); test có thể thay thế.
rng: random.Random = random.SystemRandom()


# ---------------- Hàm thuần (dễ kiểm thử) ----------------
def is_fish_available(fish: FishDef, location: str, hour: float, rod_level: int, fog: bool = False) -> bool:
    """Đúng chỗ, đúng giờ, có sương nếu loài này cần, và cần thả tới được độ sâu nó sống."""
    reach = get_game_data().fish.rod(rod_level).max_depth
    return (location in fish.locations and reach >= fish.depth[0] and hour_in_ranges(hour, fish.hours)
            and (fog or not fish.needs_fog))


def rarity_bonus(cfg: FishConfig, rod_level: int, bait: BaitDef | None = None, power: float = 0) -> dict[str, float]:
    """Hệ số cá hiếm / huyền thoại: cần × mồi × quăng xa, không vượt trần trong data."""
    rod, rules = cfg.rod(rod_level), cfg.casting
    out = {}
    for rarity, cap in rules.max_bonus.items():
        bonus = rod.rarity_bonus.get(rarity, 1.0) * (bait.rarity_bonus.get(rarity, 1.0) if bait else 1.0)
        if rarity == "rare" and power > rules.far_from:
            bonus *= rules.far_rare_mult
        out[rarity] = min(bonus, cap)
    return out


def fish_weights(cfg: FishConfig, location: str, hour: float, weather: str, rod_level: int,
                 bait: BaitDef | None = None, power: float = 0, spot_mult: float = 1, season: str | None = None,
                 fog: bool = False) -> dict[str, float]:
    """Trọng số từng loài: trọng số độ hiếm × thưởng của cần, mồi, quăng xa × thưởng thời tiết, mùa, mồi ưa thích.

    spot_mult: câu đúng điểm có đàn cá, hoặc lâu chưa gặp loài hiếm, thì các loài từ hiếm trở lên dễ gặp hơn.
    """
    bonus = rarity_bonus(cfg, rod_level, bait, power)
    weights: dict[str, float] = {}
    for f in cfg.fish:
        if not is_fish_available(f, location, hour, rod_level, fog):
            continue
        w = cfg.rarities[f.rarity].weight * bonus.get(f.rarity, 1.0)
        if f.weather and weather in f.weather:
            w *= cfg.config.weather_bonus
        if season and f.seasons:
            w *= cfg.config.season_bonus if season in f.seasons else cfg.config.off_season_mult
        if bait and bait.id in f.baits:
            w *= cfg.config.bait_match_mult
        if f.rarity != "common":
            w *= spot_mult
        weights[f.id] = w
    return weights


def fish_probabilities(cfg: FishConfig, location: str, hour: float, weather: str, rod_level: int,
                       bait: BaitDef | None = None, power: float = 0, spot_mult: float = 1, season: str | None = None,
                       fog: bool = False) -> dict[str, float]:
    weights = fish_weights(cfg, location, hour, weather, rod_level, bait, power, spot_mult, season, fog)
    total = sum(weights.values())
    return {k: v / total for k, v in weights.items()} if total > 0 else {}


def roll_fish(r: random.Random, probabilities: dict[str, float]) -> str | None:
    if not probabilities:
        return None
    ids = list(probabilities)
    return r.choices(ids, weights=[probabilities[i] for i in ids], k=1)[0]


def roll_size(r: random.Random, fish: FishDef) -> float:
    lo, hi = fish.size
    # Phân phối tam giác lệch về nhỏ: cá to hiếm hơn
    return round(r.triangular(lo, hi, lo + (hi - lo) * 0.35), 1)


def weight_of(fish: FishDef, length: float) -> float:
    """Cân nặng theo chiều dài: càng dài nặng càng nhanh."""
    (lo, hi), (kg_lo, kg_hi) = fish.size, fish.kg
    return max(0.01, round(kg_lo + (kg_hi - kg_lo) * ((length - lo) / (hi - lo)) ** 2, 2))


def roll_treasure(r: random.Random, cfg: FishConfig, location: str) -> TreasureDef | None:
    """Tỷ lệ nhỏ: móc phải vật dưới đáy thay vì cá."""
    if r.random() >= cfg.config.treasure_chance:
        return None
    pool = [t for t in cfg.treasures if t.weight > 0 and cfg.locations[location].water in t.water]
    return r.choices(pool, weights=[t.weight for t in pool], k=1)[0] if pool else None


def find_fishing_location(world: WorldConfig, cfg: FishConfig, x: float, y: float) -> str | None:
    """Địa điểm câu (hồ/biển) nếu có ô nước trong tầm với. Ưu tiên địa điểm khai báo trước trong data."""
    reach = cfg.config.reach_px
    s = world.tile_size
    tx0, tx1 = int((x - reach) // s), int((x + reach) // s)
    ty0, ty1 = int((y - reach) // s), int((y + reach) // s)
    found: set[str] = set()
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            ch = world.tile_char(tx, ty)
            if ch is None or distance_to_rect(x, y, tx * s, ty * s, s, s) > reach:
                continue
            if here := get_game_data().fishing_location(world, ch):
                found.add(here)
    for loc_id in cfg.locations:
        if loc_id in found:
            return loc_id
    return None


_FACING = {"up": (0, -1), "down": (0, 1), "left": (-1, 0), "right": (1, 0)}


def landing_spot(world: WorldConfig, x: float, y: float, facing: str, power: float, range_tiles: float) -> tuple[float, float]:
    """Điểm phao rơi: theo hướng đang nhìn, xa theo lực, không quá tầm của cần và không ra ngoài bản đồ."""
    dx, dy = _FACING[facing]
    reach = min(max(power, 0.0), 1.0) * range_tiles * world.tile_size
    edge_x, edge_y = world.width * world.tile_size - 1, world.height * world.tile_size - 1
    return min(max(x + dx * reach, 0.0), edge_x), min(max(y + dy * reach, 0.0), edge_y)


def location_at(world: WorldConfig, cfg: FishConfig, x: float, y: float) -> str | None:
    """Địa điểm câu của đúng ô chứa điểm (x, y), hoặc None nếu là đất."""
    return get_game_data().fishing_location(world, world.tile_char(int(x // world.tile_size), int(y // world.tile_size)))


def bite_delay(cfg: FishConfig, base: float, bait: BaitDef, power: float, level: int) -> float:
    """Số giây chờ cá cắn: cần (base) × mồi × quăng hoàn hảo × cấp câu cá, không dưới min_bite_seconds."""
    delay = base * (1 - bait.bite_faster) * (1 - benefits("fishing", level)["bite_faster"])
    if power >= cfg.casting.perfect_from:
        delay *= cfg.casting.perfect_bite_mult
    return max(cfg.casting.min_bite_seconds, delay)


# ---------------- Luồng nghiệp vụ ----------------
def cast(db: Session, user: User, x: float, y: float, facing: str, power: float, bait_id: str,
         request_id: str) -> dict[str, Any]:
    data = get_game_data()
    cfg = data.fish
    character = character_service.get_character(db, user)
    lock_character(db, character.id)
    # Gửi lại vì mất mạng hoặc bấm trùng: trả đúng phiên cũ, không trừ mồi và độ bền lần nữa
    again = db.scalar(select(FishingSession).where(FishingSession.character_id == character.id,
                                                   FishingSession.request_id == request_id))
    if again is not None:
        return _cast_payload(again)
    ctx = begin_action(db, user, x, y, cooldown="fishing_cast")
    character = ctx.character
    db.refresh(character, ["rod_level", "bait_id"])

    rod = cfg.rod(character.rod_level)
    owned = gear_service.owned_rod(db, character.id, rod.level)
    if owned is None or owned.durability <= 0:
        raise GameError("ROD_BROKEN", f"{rod.name} gãy mất rồi. Mang tới Tiệm Cá sửa, hoặc đổi cần khác nhé.", 409)
    bait = gear_service.require_bait(db, character, bait_id)

    world = character_service.map_of(character)
    spot = landing_spot(world, character.pos_x, character.pos_y, facing, power, rod.range_tiles)
    location = location_at(world, cfg, *spot)
    if location is None:
        db.commit()  # chỉ lưu vị trí; hụt thì không mất mồi, độ bền, thể lực
        return {"landed": False, "message": "Hụt rồi! Phao rơi trên đất mất."}
    if location == "lake" and character.map_id == HOME_MAP:
        raise GameError("HOME_POND", "Ao nhà chỉ để nuôi cá thôi, muốn câu thì ra hồ ở Sảnh hoặc bờ biển nhé.", 409)
    trip = sea_service.require_fishing(db, character, ctx.now) if data.zones.is_sea(character.map_id) else None
    if not any(bag_room(db, character.id, code) or (trip and sea_service.hold_room(trip, code))
               for code in (f"fish_{f.id}" for f in cfg.fish if location in f.locations)):
        raise GameError("BAG_FULL", "Túi đầy rồi, không chứa thêm được con cá nào. Bán bớt hoặc cất vào kho nhé.", 409)
    # Phao rơi đúng chỗ có đàn cá (chưa bị vơi) thì cắn nhanh hơn và dễ gặp cá hiếm hơn
    delay = bite_delay(cfg, rng.uniform(*rod.bite_seconds), bait, power, levels_of(db, character)["fishing"])
    school = zone_service.spot_at(world, *spot)
    if school and zone_service.spot_stock(db, character.id, school, ctx.now) > 0:
        delay = max(cfg.casting.min_bite_seconds, delay * (1 - school.bite_faster))
    else:
        school = None
    bite_at = ctx.now + timedelta(seconds=delay)
    # Sương mù khó thấy phao, sóng lớn khó giữ cần: vùng xanh nhỏ lại một chút
    zone_mult = data.zones.fog_zone_mult if zone_service.fog_at(character.map_id, ctx.now) else 1.0
    if trip:
        zone_mult *= sea_service.state_at(ctx.now).zone_mult
    plan = _plan(db, character, location, rod, bait, power, school.rare_mult if school else 1, zone_mult, bite_at)
    if plan is None:
        raise GameError("NO_FISH_HERE", f"{rod.name} chỉ thả sâu được {rod.max_depth:g} m, lúc này không có con nào ở tầm đó.", 409)
    spend(db, character, "fish")

    owned.durability -= 1
    remove_item(db, character.id, bait.item_code, 1)
    character.bait_id = bait.id
    switched = gear_service.settle_bait(db, character)

    # Mỗi nhân vật chỉ có một phiên câu đang mở
    db.execute(
        update(FishingSession)
        .where(FishingSession.character_id == character.id, FishingSession.status == "active")
        .values(status="cancelled", resolved_at=ctx.now)
    )
    session = FishingSession(
        id=str(uuid.uuid4()),
        request_id=request_id,
        seed=rng.getrandbits(32),
        character_id=character.id,
        location=location,
        rod_level=rod.level,
        bait_id=bait.id,
        power=power,
        spot_x=spot[0],
        spot_y=spot[1],
        fishing_spot=school.id if school else None,
        zone_mult=round(zone_mult, 4),
        plan=plan,
        cast_at=ctx.now,
        bite_at=bite_at,
        status="active",
    )
    db.add(session)
    db.commit()
    out_of = quantity_of(db, character.id, bait.item_code) == 0
    notice = None
    if switched:
        notice = f"Hết {bait.name}, đã chuyển sang {switched.name}."
    elif out_of:
        notice = f"Đây là con {bait.name} cuối cùng. Nhớ ghé Tiệm Cá mua thêm mồi nhé!"
    return {**_cast_payload(session), "notice": notice}


def _plan(db: Session, character: Character, location: str, rod: RodDef, bait: BaitDef, power: float, rare_mult: float,
          zone_mult: float, bite_at: datetime) -> dict[str, Any] | None:
    """Chọn sẵn thứ sẽ cắn câu và thông số ván chơi tương ứng. None nếu lúc này không loài nào câu được."""
    data = get_game_data()
    cfg, env = data.fish, data.environment
    tackle = catch_service.best_tackle(db, character.id)
    treasure = roll_treasure(rng, cfg, location)
    if treasure:
        params = minigame_params(location, rod, zone_mult, tackle)
        return {"treasure": treasure.id, "kg": treasure.kg, "params": params.__dict__, "hint": None}
    probs = fish_probabilities(
        cfg, location, game_clock(bite_at, env).hour_float, WeatherTimeline(env).weather_at(bite_at), rod.level, bait, power,
        rare_mult * cfg.config.pity.mult(character.fish_pity), season_at(bite_at, env).id,
        zone_service.fog_at(character.map_id, bite_at) > 0)
    fish_id = roll_fish(rng, probs)
    if fish_id is None:
        return None
    fish = cfg.fish_by_id()[fish_id]
    length = roll_size(rng, fish)
    kg = weight_of(fish, length)
    params = minigame_params(location, rod, zone_mult, tackle, fish, kg)
    sense = _sense(rod, tackle)
    hint = None
    if sense >= cfg.difficulty.hint_from:
        hint = "big" if params.hold_surge else "medium" if kg >= 1 else "small"
    return {"fish": fish.id, "length": length, "kg": kg, "params": params.__dict__, "hint": hint}


def _sense(rod: RodDef, tackle: dict[str, TackleDef]) -> float:
    return min(1.0, rod.sensitivity + (tackle["float"].sense_add if "float" in tackle else 0))


def _cast_payload(session: FishingSession) -> dict[str, Any]:
    cfg = get_game_data().fish
    school = next((s for s in get_game_data().zones.fishing_spots if s.id == session.fishing_spot), None)
    return {
        "landed": True,
        "session_id": session.id,
        "location": session.location,
        "location_name": school.name if school else cfg.locations[session.location].name,
        "school": school.id if school else None,
        "spot": {"x": session.spot_x, "y": session.spot_y},
        "rod_level": session.rod_level,
        "bait": session.bait_id,
        "perfect": (session.power or 0) >= cfg.casting.perfect_from,
        "notice": None,
        "bite_in_seconds": max(0.0, round((session.bite_at - clock.utcnow()).total_seconds(), 2)),
        # Cần nhạy thì biết trước cá cỡ nào; không bao giờ nói là loài gì
        "hint": session.plan["hint"],
        "minigame": {**session.plan["params"], "seed": session.seed, "tick_hz": TICK_HZ,
                     "max_seconds": cfg.config.max_reel_seconds},
    }


def pull_of(rod: RodDef, tackle: dict[str, TackleDef]) -> float:
    """Lực kéo (kg) của cần cộng dây."""
    return rod.pull_kg * (tackle["line"].pull_mult if "line" in tackle else 1)


def minigame_params(location: str, rod: RodDef, zone_mult: float = 1, tackle: dict[str, TackleDef] | None = None,
                    fish: FishDef | None = None, kg: float = 0) -> MinigameParams:
    """Thông số ván chơi: địa điểm và loài quyết định độ khó, cần và phụ kiện bù lại; cá nặng so với lực kéo thì căng dây."""
    data, tackle = get_game_data(), tackle or {}
    loc, rules, tension = data.fish.locations[location], data.fish.difficulty, data.fish.tension
    above = (fish.difficulty if fish else rules.pivot) - rules.pivot
    zone = rod.zone_size * zone_mult * (1 - rules.zone_per_level * above)
    if loc.water not in rod.water:
        zone *= rules.off_water_zone_mult
    strain = kg / pull_of(rod, tackle)
    fight: dict[str, float] = {}
    gain = loc.minigame.progress_gain * rod.reel_speed * (1 - rules.gain_per_level * above)
    if fish and kg >= tension.min_kg and strain >= tension.from_ratio:
        gain /= 1 + tension.long_fight * strain
        fight = {"hold_calm": round(tension.hold_calm * strain * strain, 4), "hold_surge": round(tension.hold_surge * strain, 4),
                 "release_drop": tension.release_drop, "calm_min": tension.calm_seconds[0], "calm_max": tension.calm_seconds[1],
                 "surge_min": tension.surge_seconds[0], "surge_max": tension.surge_seconds[1],
                 "surge_gain_mult": tension.surge_gain_mult, "surge_loss_mult": tension.surge_loss_mult}
    phys = data.fish.minigame_physics
    # Chừa 2 giây cuối để gói kết quả kịp tới server trước hạn max_reel_seconds
    limit_ticks = int(max(5.0, data.fish.config.max_reel_seconds - 2) * TICK_HZ)
    return MinigameParams(
        zone_size=round(min(0.8, max(0.12, zone)), 4),
        fish_speed=round(loc.minigame.fish_speed * (1 + rules.speed_per_level * above), 4),
        progress_gain=round(gain, 4),
        progress_loss=round(loc.minigame.progress_loss * (tackle["net"].loss_mult if "net" in tackle else 1), 4),
        rise_accel=phys.rise_accel,
        fall_accel=phys.fall_accel,
        max_speed=phys.max_speed,
        start_progress=round(phys.start_progress + rules.sense_start_bonus * _sense(rod, tackle), 4),
        slack_seconds=phys.slack_seconds,
        limit_ticks=limit_ticks,
        **fight,
    )


MAX_TOGGLES = 4000
# Người thật không thể chơi xong nhanh hơn thời gian mô phỏng; cho phép lệch 15% + 0,3 giây do độ trễ/khung hình
REAL_TIME_TOLERANCE = 0.85
REAL_TIME_SLACK = 0.3


def reel(db: Session, user: User, session_id: str, toggles: list[int]) -> dict[str, Any]:
    """Kết thúc lượt câu: server CHẠY LẠI minigame từ seed + nhịp bấm/thả để tự quyết thắng/thua."""
    data = get_game_data()
    cfg = data.fish
    character = character_service.get_character(db, user)
    session = db.scalar(
        select(FishingSession).where(FishingSession.id == session_id).with_for_update()
    )
    if session is None or session.character_id != character.id:
        raise GameError("SESSION_NOT_FOUND", "Không tìm thấy lượt câu này.", 404)
    if session.status != "active":
        raise GameError("SESSION_CLOSED", "Lượt câu này đã kết thúc.", 409)

    now = clock.utcnow()
    since_bite = (now - session.bite_at).total_seconds()

    def finish(status: str, message: str) -> dict[str, Any]:
        session.status = status
        session.resolved_at = now
        db.commit()
        return {"caught": False, "reason": status, "message": message}

    if since_bite < 0:
        return finish("escaped", "Giật cần sớm quá, cá chưa cắn câu!")
    if since_bite < cfg.config.min_reel_seconds:
        return finish("escaped", "Kéo vội quá làm cá sợ chạy mất rồi!")
    if since_bite > cfg.config.max_reel_seconds:
        return finish("expired", "Cá đã ăn mồi rồi bơi mất…")
    if session.seed is None or not session.plan:
        return finish("escaped", "Lượt câu không hợp lệ.")
    plan = session.plan
    params = MinigameParams(**plan["params"])
    if len(toggles) > MAX_TOGGLES or any(b <= a for a, b in zip(toggles, toggles[1:])) \
            or any(t < 0 or t >= params.limit_ticks for t in toggles):
        return finish("escaped", "Dữ liệu ván câu không hợp lệ.")
    outcome, ticks = simulate(session.seed, params, toggles)
    if since_bite < ticks / TICK_HZ * REAL_TIME_TOLERANCE - REAL_TIME_SLACK:
        # Kết quả cần nhiều thời gian chơi hơn thời gian thực đã trôi qua → gửi kết quả bịa
        return finish("escaped", "Kéo vội quá làm cá sợ chạy mất rồi!")
    if outcome == "snap":
        pull = pull_of(cfg.rod(session.rod_level), catch_service.best_tackle(db, character.id))
        return finish("snapped", f"Đứt dây rồi! Con này nặng cỡ {plan['kg']:.0f} kg, đồ câu của bạn chịu khoảng {pull:g} kg. "
                                 "Nhả cần lúc cá vùng, hoặc đổi cần và dây khỏe hơn nhé.")
    if outcome != "win":
        return finish("escaped", "Ôi, cá vùng thoát mất rồi!")
    if "treasure" in plan:
        return _land_treasure(db, character, session, cfg.treasure_by_id()[plan["treasure"]], now)

    school = next((s for s in data.zones.fishing_spots if s.id == session.fishing_spot), None)
    fish_id, size, kg = plan["fish"], plan["length"], plan["kg"]
    fish = cfg.fish_by_id().get(fish_id)
    if fish is None:  # loài vừa bị gỡ khỏi data/ giữa lượt câu
        return finish("escaped", "Ôi, cá vùng thoát mất rồi!")

    session.status = "caught"
    session.result_fish_id = fish_id
    session.resolved_at = now

    # Túi không chứa nổi con này: thả về nước, vẫn tính sổ sưu tầm và kinh nghiệm
    lock_character(db, character.id)
    code = f"fish_{fish_id}"
    # Trên thuyền có thùng đá thì cá vào thùng trước, hết chỗ mới vào túi
    trip = sea_service.active_trip(db, character.id)
    hold = None
    if trip and sea_service.hold_room(trip, kg):
        catch_service.add(db, character.id, fish, size, kg, "hold", now)
        hold = sea_service.stow(trip, code)
    kept = hold is not None or can_hold_fish(db, character.id, code, kg)
    inventory = []
    if kept and hold is None:
        catch_service.add(db, character.id, fish, size, kg, "bag", now)
        inventory.append({"item_code": code, "quantity": add_item(db, character.id, code, 1)})
    # Bảo hiểm xui: gặp loài hiếm trở lên thì tính lại từ đầu
    character.fish_pity = character.fish_pity + 1 if fish.rarity == "common" else 0
    if school:
        zone_service.take_from_spot(db, character.id, school, now)
    entry = db.get(CollectionEntry, (character.id, fish_id))
    first_time = entry is None
    if entry is None:
        entry = CollectionEntry(character_id=character.id, fish_id=fish_id, count=0, best_size=0, best_kg=0, first_caught_at=now)
        db.add(entry)
    new_record = kg > entry.best_kg
    entry.count += 1
    entry.best_size = max(entry.best_size, size)
    entry.best_kg = max(entry.best_kg, kg)
    entry.last_caught_at = now

    gains = reward_work(db, character, "fishing", fish.exp)
    # Giai đoạn 5: nhiệm vụ & thành tựu
    from app.services.progress_service import record, record_max

    notices = record(db, character.id, "fish_caught", 1,
                     tags={"location": session.location, "rarity": fish.rarity, "fish": fish.id},
                     extra_stats={"fish_legendary": 1} if fish.rarity == "legendary" else None)
    species = db.scalar(select(func.count()).select_from(CollectionEntry).where(CollectionEntry.character_id == character.id))
    notices += record_max(db, character.id, "fish_species", species or 0)
    notices += record_max(db, character.id, "heaviest_fish_kg", int(kg))
    if first_time:
        db.flush()
        have = set(db.scalars(select(CollectionEntry.fish_id).where(CollectionEntry.character_id == character.id)))
        for area in cfg.areas:
            if fish.id in (need := area_species(cfg, area.locations)) and need <= have:
                notices += record_max(db, character.id, f"set_{area.id}", 1)
    island_record = _island_record(db, character.id, fish, size, kg, now)
    contest_best = contest_service.submit(db, character.id, fish, kg, session.location, now)
    if fish.drop:
        dropped = _give(db, character, fish.drop, f"Rơi ra từ {fish.name} bạn câu được.", now)
        inventory += dropped["inventory"]
    db.commit()

    rarity = cfg.rarities[fish.rarity]
    return {
        "caught": True,
        "message": f"Bạn câu được {fish.name} dài {size:g} cm, nặng {kg:g} kg!"
                   + (" Đã cho vào thùng đá." if hold else "" if kept else " Túi không đủ chỗ nên bạn thả nó về nước.")
                   + (f" Kèm theo {data.items[fish.drop].name}!" if fish.drop else ""),
        "hold": hold,
        "school": school.id if school else None,
        "released": not kept,
        "fish": {
            "id": fish.id,
            "name": fish.name,
            "rarity": fish.rarity,
            "rarity_name": rarity.name,
            "rarity_color": rarity.color,
            "color": fish.color,
            "size": size,
            "kg": kg,
            "price": catch_service.unit_value(fish, kg, 1.0),
            "desc": fish.desc,
        },
        "island_record": island_record,
        "contest_best": contest_best,
        "first_time": first_time,
        "new_record": new_record and not first_time,
        "inventory": inventory,
        **gains,
        "notifications": notices,
    }


def area_species(cfg: FishConfig, locations: list[str]) -> set[str]:
    """Mọi loài sống ở một khu, để tính đã sưu tầm đủ bộ chưa."""
    return {f.id for f in cfg.fish if set(f.locations) & set(locations)}


def _island_record(db: Session, character_id: int, fish: FishDef, length: float, kg: float, now: datetime) -> bool:
    """Cập nhật kỷ lục toàn đảo của loài này (chưa commit). Chỉ ghi khi nặng hơn kỷ lục cũ."""
    row = db.get(FishingRecord, fish.id)
    if row is not None and kg <= row.kg:
        return False
    if row is None:
        row = FishingRecord(fish_id=fish.id)
        db.add(row)
    row.character_id, row.kg, row.length, row.caught_at = character_id, kg, length, now
    db.flush()
    return True


def _give(db: Session, character: Character, code: str, note: str, now: datetime) -> dict[str, Any]:
    """Trao một vật phẩm hiếm: túi đầy thì gửi vào hộp quà để không bao giờ mất."""
    from app.models import Gift

    if bag_room(db, character.id, code) > 0:
        return {"inventory": [{"item_code": code, "quantity": add_item(db, character.id, code, 1)}], "gifted": False}
    db.add(Gift(character_id=character.id, message=f"Túi đầy nên mình giữ giúp bạn. {note}", coins=0,
                items=[{"kind": "item", "code": code, "qty": 1}], author="Người giữ bến", created_at=now))
    return {"inventory": [], "gifted": True}


def _land_treasure(db: Session, character: Character, session: FishingSession, treasure: TreasureDef, now: datetime) -> dict[str, Any]:
    """Kéo lên được vật dưới đáy: rương xu, đồ cho vào túi, hoặc nội thất cổ gửi về kho ở nhà."""
    from app.services.house_service import add_to_storage
    from app.services.progress_service import record

    data = get_game_data()
    lock_character(db, character.id)
    db.refresh(character, ["coins"])
    session.status, session.result_fish_id, session.resolved_at = "caught", None, now
    inventory: list[dict[str, Any]] = []
    name, extra, letter = treasure.name, "", None
    if treasure.kind == "coins":
        coins = rng.randint(*treasure.coins)
        change_coins(db, character, coins, "treasure", ref=treasure.id)
        extra = f"Bên trong có {coins} xu!"
    elif treasure.kind == "furniture":
        found = data.furniture.by_id()[rng.choice(treasure.furniture)]
        add_to_storage(db, character.id, {found.id: 1})
        name, extra = found.name, "Đã gửi về kho nội thất ở nhà bạn."
    else:
        given = _give(db, character, f"treasure_{treasure.id}", f"{treasure.name} bạn vớt được.", now)
        inventory, extra = given["inventory"], "Túi đầy nên đã để vào hộp quà." if given["gifted"] else ""
        letter = rng.choice(treasure.letters) if treasure.letters else None
    gains = reward_work(db, character, "fishing", 15)
    notices = record(db, character.id, "treasure_found", 1)
    db.commit()
    return {"caught": True, "message": f"Vớt được {name}! {extra}".strip(), "released": False, "hold": None, "school": None,
            "treasure": {"id": treasure.id, "name": name, "kind": treasure.kind, "color": treasure.color, "desc": treasure.desc,
                         "extra": extra, "letter": letter, "price": treasure.price},
            "inventory": inventory, **gains, "notifications": notices}


def collection(db: Session, user: User) -> dict[str, Any]:
    """Sổ sưu tầm: mọi loài cá, loài chưa câu được thì ẩn tên nhưng vẫn có gợi ý."""
    cfg = get_game_data().fish
    character = character_service.get_character(db, user)
    entries = {
        e.fish_id: e for e in db.scalars(select(CollectionEntry).where(CollectionEntry.character_id == character.id))
    }
    records = {r.fish_id: (r.kg, name, r.character_id) for r, name in db.execute(
        select(FishingRecord, Character.name).join(Character, Character.id == FishingRecord.character_id))}
    out = []
    for f in cfg.fish:
        e = entries.get(f.id)
        top = records.get(f.id) if e else None
        out.append({
            "id": f.id,
            "caught": e is not None,
            "name": f.name if e else "???",
            "rarity": f.rarity,
            "color": f.color,
            "locations": f.locations,
            "hours": f.hours,
            "weather": f.weather,
            "min_rod_level": f.min_rod_level,
            "price": f.price if e else None,
            "count": e.count if e else 0,
            "best_size": e.best_size if e else None,
            "best_kg": e.best_kg if e else None,
            "desc": f.desc if e else None,
            "seasons": f.seasons,
            "depth": f.depth,
            "baits": f.baits if e else [],
            "needs_fog": f.needs_fog,
            "island_record": {"kg": top[0], "name": top[1], "is_me": top[2] == character.id} if top else None,
        })
    have = set(entries)
    areas = []
    for a in cfg.areas:
        need = area_species(cfg, a.locations)
        areas.append({"id": a.id, "name": a.name, "icon": a.icon, "fish": sorted(need), "caught": len(need & have), "total": len(need)})
    return {"total": len(cfg.fish), "caught": len(have & {f.id for f in cfg.fish}), "fish": out, "areas": areas}
