"""Câu cá: quăng cần -> server hẹn giờ cá cắn -> client chơi minigame -> server kiểm tra thời gian và chọn loài cá.

Client KHÔNG bao giờ chọn loài cá: client chỉ báo "giữ được cá hay không";
server kiểm tra thời điểm báo có hợp lệ (sau lúc cá cắn, đủ lâu cho minigame, chưa quá hạn)
rồi tự quay xác suất theo địa điểm, giờ trong game, thời tiết và cấp cần câu.
"""
from __future__ import annotations

import random
import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.models import CollectionEntry, FishingSession, User
from app.services import character_service, clock, gear_service, sea_service, zone_service
from app.services.environment import WeatherTimeline, game_clock, hour_in_ranges
from app.services.fishing_sim import TICK_HZ, MinigameParams, simulate
from app.services.errors import GameError
from app.services.game_data import HOME_MAP, BaitDef, FishConfig, FishDef, WorldConfig, get_game_data
from app.services.interaction import begin_action, distance_to_rect
from app.services.inventory_service import add_item, bag_room, lock_character, quantity_of, remove_item
from app.services.progression import benefits, levels_of, reward_work
from app.services.vitals_service import spend

# Nguồn ngẫu nhiên an toàn (không đoán trước được từ kết quả cũ); test có thể thay thế.
rng: random.Random = random.SystemRandom()


# ---------------- Hàm thuần (dễ kiểm thử) ----------------
def is_fish_available(fish: FishDef, location: str, hour: float, rod_level: int) -> bool:
    return location in fish.locations and rod_level >= fish.min_rod_level and hour_in_ranges(hour, fish.hours)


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
                 bait: BaitDef | None = None, power: float = 0, spot_mult: float = 1) -> dict[str, float]:
    """Trọng số từng loài: trọng số độ hiếm × thưởng của cần, mồi, quăng xa × thưởng thời tiết ưa thích.

    spot_mult: câu đúng điểm có đàn cá thì cá hiếm và huyền thoại dễ gặp hơn.
    """
    bonus = rarity_bonus(cfg, rod_level, bait, power)
    weights: dict[str, float] = {}
    for f in cfg.fish:
        if not is_fish_available(f, location, hour, rod_level):
            continue
        w = cfg.rarities[f.rarity].weight * bonus.get(f.rarity, 1.0)
        if f.weather and weather in f.weather:
            w *= cfg.config.weather_bonus
        if f.rarity != "common":
            w *= spot_mult
        weights[f.id] = w
    return weights


def fish_probabilities(cfg: FishConfig, location: str, hour: float, weather: str, rod_level: int,
                       bait: BaitDef | None = None, power: float = 0, spot_mult: float = 1) -> dict[str, float]:
    weights = fish_weights(cfg, location, hour, weather, rod_level, bait, power, spot_mult)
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
    delay = bite_delay(cfg, rng.uniform(*rod.bite_seconds), bait, power, levels_of(db, character)["fishing"])
    # Phao rơi đúng chỗ có đàn cá (chưa bị vơi) thì cắn nhanh hơn; loài cá tính lúc kéo
    school = zone_service.spot_at(world, *spot)
    if school and zone_service.spot_stock(db, character.id, school, ctx.now) > 0:
        delay = max(cfg.casting.min_bite_seconds, delay * (1 - school.bite_faster))
    else:
        school = None
    # Sương mù khó thấy phao, sóng lớn khó giữ cần: vùng xanh nhỏ lại một chút
    zone_mult = data.zones.fog_zone_mult if zone_service.fog_at(character.map_id, ctx.now) else 1.0
    if trip:
        zone_mult *= sea_service.state_at(ctx.now).zone_mult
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
        cast_at=ctx.now,
        bite_at=ctx.now + timedelta(seconds=delay),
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


def _cast_payload(session: FishingSession) -> dict[str, Any]:
    cfg = get_game_data().fish
    params = minigame_params(session.location, session.rod_level, session.zone_mult)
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
        "minigame": {**params.__dict__, "seed": session.seed, "tick_hz": TICK_HZ,
                     "max_seconds": cfg.config.max_reel_seconds},
    }


def minigame_params(location: str, rod_level: int, zone_mult: float = 1) -> MinigameParams:
    """Thông số minigame từ data/fish.json — giống hệt nhau lúc quăng cần và lúc server chạy lại ván chơi."""
    data = get_game_data()
    loc = data.fish.locations[location]
    phys = data.fish.minigame_physics
    # Chừa 2 giây cuối để gói kết quả kịp tới server trước hạn max_reel_seconds
    limit_ticks = int(max(5.0, data.fish.config.max_reel_seconds - 2) * TICK_HZ)
    return MinigameParams(
        zone_size=round(data.fish.rod(rod_level).zone_size * zone_mult, 4),
        fish_speed=loc.minigame.fish_speed,
        progress_gain=loc.minigame.progress_gain,
        progress_loss=loc.minigame.progress_loss,
        rise_accel=phys.rise_accel,
        fall_accel=phys.fall_accel,
        max_speed=phys.max_speed,
        start_progress=phys.start_progress,
        slack_seconds=phys.slack_seconds,
        limit_ticks=limit_ticks,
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
    if session.seed is None:
        return finish("escaped", "Lượt câu không hợp lệ.")
    params = minigame_params(session.location, session.rod_level, session.zone_mult)
    if len(toggles) > MAX_TOGGLES or any(b <= a for a, b in zip(toggles, toggles[1:])) \
            or any(t < 0 or t >= params.limit_ticks for t in toggles):
        return finish("escaped", "Dữ liệu ván câu không hợp lệ.")
    outcome, ticks = simulate(session.seed, params, toggles)
    if since_bite < ticks / TICK_HZ * REAL_TIME_TOLERANCE - REAL_TIME_SLACK:
        # Kết quả cần nhiều thời gian chơi hơn thời gian thực đã trôi qua → gửi kết quả bịa
        return finish("escaped", "Kéo vội quá làm cá sợ chạy mất rồi!")
    if outcome != "win":
        return finish("escaped", "Ôi, cá vùng thoát mất rồi!")

    # Loài cá do server quyết định dựa trên thời điểm cá cắn
    env = data.environment
    hour = game_clock(session.bite_at, env).hour_float
    weather = WeatherTimeline(env).weather_at(session.bite_at)
    school = next((s for s in data.zones.fishing_spots if s.id == session.fishing_spot), None)
    probs = fish_probabilities(cfg, session.location, hour, weather, session.rod_level,
                               cfg.baits_by_id().get(session.bait_id), session.power or 0, school.rare_mult if school else 1)
    fish_id = roll_fish(rng, probs)
    if fish_id is None:
        return finish("escaped", "Lúc này chẳng có con cá nào quanh đây…")
    fish = cfg.fish_by_id()[fish_id]
    size = roll_size(rng, fish)

    session.status = "caught"
    session.result_fish_id = fish_id
    session.resolved_at = now

    # Túi không chứa nổi con này: thả về nước, vẫn tính sổ sưu tầm và kinh nghiệm
    lock_character(db, character.id)
    code = f"fish_{fish_id}"
    # Trên thuyền có thùng đá thì cá vào thùng trước, hết chỗ mới vào túi
    trip = sea_service.active_trip(db, character.id)
    hold = sea_service.stow(trip, code) if trip and sea_service.hold_room(trip, code) else None
    kept = hold is not None or bag_room(db, character.id, code) > 0
    inventory = [{"item_code": code, "quantity": add_item(db, character.id, code, 1)}] if kept and hold is None else []
    if school:
        zone_service.take_from_spot(db, character.id, school, now)
    entry = db.get(CollectionEntry, (character.id, fish_id))
    first_time = entry is None
    if entry is None:
        entry = CollectionEntry(character_id=character.id, fish_id=fish_id, count=0, best_size=0, first_caught_at=now)
        db.add(entry)
    new_record = size > entry.best_size
    entry.count += 1
    entry.best_size = max(entry.best_size, size)
    entry.last_caught_at = now

    gains = reward_work(db, character, "fishing", fish.exp)
    # Giai đoạn 5: nhiệm vụ & thành tựu
    from app.services.progress_service import record, record_max

    notices = record(db, character.id, "fish_caught", 1,
                     tags={"location": session.location, "rarity": fish.rarity, "fish": fish.id},
                     extra_stats={"fish_legendary": 1} if fish.rarity == "legendary" else None)
    species = db.scalar(select(func.count()).select_from(CollectionEntry).where(CollectionEntry.character_id == character.id))
    notices += record_max(db, character.id, "fish_species", species or 0)
    db.commit()

    rarity = cfg.rarities[fish.rarity]
    return {
        "caught": True,
        "message": f"Bạn câu được {fish.name} dài {size:g} cm!"
                   + (" Đã cho vào thùng đá." if hold else "" if kept else " Túi không đủ chỗ nên bạn thả nó về nước."),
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
            "price": fish.price,
        },
        "first_time": first_time,
        "new_record": new_record and not first_time,
        "inventory": inventory,
        **gains,
        "notifications": notices,
    }


def collection(db: Session, user: User) -> dict[str, Any]:
    """Sổ sưu tầm: mọi loài cá, loài chưa câu được thì ẩn tên nhưng vẫn có gợi ý."""
    cfg = get_game_data().fish
    character = character_service.get_character(db, user)
    entries = {
        e.fish_id: e for e in db.scalars(select(CollectionEntry).where(CollectionEntry.character_id == character.id))
    }
    out = []
    for f in cfg.fish:
        e = entries.get(f.id)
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
        })
    return {"total": len(cfg.fish), "caught": len(entries), "fish": out}
