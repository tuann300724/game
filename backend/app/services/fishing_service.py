"""Câu cá: quăng cần -> server hẹn giờ cá cắn -> client chơi minigame -> server kiểm tra thời gian và chọn loài cá.

Client KHÔNG bao giờ chọn loài cá: client chỉ báo "giữ được cá hay không";
server kiểm tra thời điểm báo có hợp lệ (sau lúc cá cắn, đủ lâu cho minigame, chưa quá hạn)
rồi tự quay xác suất theo địa điểm, giờ trong game, thời tiết và cấp cần câu.
"""
from __future__ import annotations

import math
import random
import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.models import CollectionEntry, FishingSession, User
from app.services import character_service, clock
from app.services.environment import WeatherTimeline, game_clock, hour_in_ranges
from app.services.fishing_sim import TICK_HZ, MinigameParams, simulate
from app.services.errors import GameError
from app.services.game_data import HUB_MAP, FishConfig, FishDef, WorldConfig, get_game_data
from app.services.interaction import begin_action, distance_to_rect
from app.services.inventory_service import add_item, bag_room, change_coins, lock_character
from app.services.progression import add_character_exp, add_skill_exp, get_skills
from app.services.vitals_service import spend

# Nguồn ngẫu nhiên an toàn (không đoán trước được từ kết quả cũ); test có thể thay thế.
rng: random.Random = random.SystemRandom()


# ---------------- Hàm thuần (dễ kiểm thử) ----------------
def is_fish_available(fish: FishDef, location: str, hour: float, rod_level: int) -> bool:
    return location in fish.locations and rod_level >= fish.min_rod_level and hour_in_ranges(hour, fish.hours)


def fish_weights(cfg: FishConfig, location: str, hour: float, weather: str, rod_level: int) -> dict[str, float]:
    """Trọng số từng loài: trọng số độ hiếm × thưởng của cần câu × thưởng thời tiết ưa thích."""
    rod = cfg.rod(rod_level)
    weights: dict[str, float] = {}
    for f in cfg.fish:
        if not is_fish_available(f, location, hour, rod_level):
            continue
        w = cfg.rarities[f.rarity].weight * rod.rarity_bonus.get(f.rarity, 1.0)
        if f.weather and weather in f.weather:
            w *= cfg.config.weather_bonus
        weights[f.id] = w
    return weights


def fish_probabilities(cfg: FishConfig, location: str, hour: float, weather: str, rod_level: int) -> dict[str, float]:
    weights = fish_weights(cfg, location, hour, weather, rod_level)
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
            for loc_id, loc in cfg.locations.items():
                if ch in loc.tiles:
                    found.add(loc_id)
    for loc_id in cfg.locations:
        if loc_id in found:
            return loc_id
    return None


# ---------------- Luồng nghiệp vụ ----------------
def cast(db: Session, user: User, x: float, y: float) -> dict[str, Any]:
    data = get_game_data()
    ctx = begin_action(db, user, x, y, cooldown="fishing_cast")
    character = ctx.character
    from app.services.character_service import map_of

    location = find_fishing_location(map_of(character), data.fish, character.pos_x, character.pos_y)
    if location is None:
        raise GameError("NOT_NEAR_WATER", "Hãy đứng sát mép hồ hoặc biển để quăng cần nhé.", 409)

    if not any(bag_room(db, character.id, f"fish_{f.id}") for f in data.fish.fish if location in f.locations):
        raise GameError("BAG_FULL", "Túi đầy rồi, không chứa thêm được con cá nào. Bán bớt hoặc cất vào kho nhé.", 409)
    spend(db, character, "fish", "fishing_cast")

    # Mỗi nhân vật chỉ có một phiên câu đang mở
    db.execute(
        update(FishingSession)
        .where(FishingSession.character_id == character.id, FishingSession.status == "active")
        .values(status="cancelled", resolved_at=ctx.now)
    )
    rod = data.fish.rod(character.rod_level)
    delay = rng.uniform(*rod.bite_seconds)
    seed = rng.getrandbits(32)
    session = FishingSession(
        seed=seed,
        id=str(uuid.uuid4()),
        character_id=character.id,
        location=location,
        rod_level=character.rod_level,
        cast_at=ctx.now,
        bite_at=ctx.now + timedelta(seconds=delay),
        status="active",
    )
    db.add(session)
    db.commit()

    loc = data.fish.locations[location]
    params = minigame_params(location, character.rod_level)
    return {
        "session_id": session.id,
        "location": location,
        "location_name": loc.name,
        "bite_in_seconds": round(delay, 3),
        "minigame": {**params.__dict__, "seed": seed, "tick_hz": TICK_HZ,
                     "max_seconds": data.fish.config.max_reel_seconds},
    }


def minigame_params(location: str, rod_level: int) -> MinigameParams:
    """Thông số minigame từ data/fish.json — giống hệt nhau lúc quăng cần và lúc server chạy lại ván chơi."""
    data = get_game_data()
    loc = data.fish.locations[location]
    phys = data.fish.minigame_physics
    # Chừa 2 giây cuối để gói kết quả kịp tới server trước hạn max_reel_seconds
    limit_ticks = int(max(5.0, data.fish.config.max_reel_seconds - 2) * TICK_HZ)
    return MinigameParams(
        zone_size=data.fish.rod(rod_level).zone_size,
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
    params = minigame_params(session.location, session.rod_level)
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
    probs = fish_probabilities(cfg, session.location, hour, weather, session.rod_level)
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
    kept = bag_room(db, character.id, f"fish_{fish_id}") > 0
    inventory = [{"item_code": f"fish_{fish_id}", "quantity": add_item(db, character.id, f"fish_{fish_id}", 1)}] if kept else []
    entry = db.get(CollectionEntry, (character.id, fish_id))
    first_time = entry is None
    if entry is None:
        entry = CollectionEntry(character_id=character.id, fish_id=fish_id, count=0, best_size=0, first_caught_at=now)
        db.add(entry)
    new_record = size > entry.best_size
    entry.count += 1
    entry.best_size = max(entry.best_size, size)
    entry.last_caught_at = now

    skill = add_skill_exp(db, character.id, "fishing", fish.exp)
    char_gain = add_character_exp(character, max(1, math.ceil(fish.exp / 2)))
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
                   + ("" if kept else " Túi không đủ chỗ nên bạn thả nó về nước."),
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
        "skill": {"code": "fishing", **skill.__dict__},
        "character_level_up": char_gain.leveled_up,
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


def upgrade_rod(db: Session, user: User, x: float, y: float) -> dict[str, Any]:
    """Nâng cấp cần câu ở Tiệm Cá: cần đủ cấp kỹ năng câu cá và đủ xu."""
    from app.services.shop_service import require_shop_nearby

    data = get_game_data()
    ctx = begin_action(db, user, x, y, cooldown="shop", map_id=HUB_MAP)
    character = ctx.character
    shop = require_shop_nearby(character, lambda s: s.sells_rods)
    if character.rod_level >= len(data.fish.rods):
        raise GameError("ROD_MAX", "Cần câu của bạn đã là loại tốt nhất rồi!", 409)
    nxt = data.fish.rod(character.rod_level + 1)
    fishing_level = get_skills(db, character.id)["fishing"].level
    if fishing_level < nxt.required_fishing_level:
        raise GameError(
            "SKILL_TOO_LOW",
            f"Cần kỹ năng Câu cá cấp {nxt.required_fishing_level} để dùng {nxt.name}.",
            409,
        )
    change_coins(db, character, -nxt.price, "rod_upgrade", ref=f"{shop.id}:{nxt.level}")
    character.rod_level = nxt.level
    db.commit()
    return {"message": f"Đã nâng cấp lên {nxt.name}!", "rod_level": nxt.level, "rod_name": nxt.name}
