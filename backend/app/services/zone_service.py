"""Khu câu cá mới: sương mù, điểm câu có đàn cá, vùng đã mở (số liệu ở data/zones.json)."""
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from sqlalchemy.orm import Session

from app.models import SpotStock, User, ZoneUnlock
from app.services import clock
from app.services.environment import WeatherTimeline, game_clock, hour_in_ranges
from app.services.game_data import WorldConfig, get_game_data
from app.services.sea_config import FishingSpot, ZoneDef


# ---------- Sương mù ----------
def fog_at(map_id: str | None, now: datetime) -> float:
    """Độ dày sương 0..1 ở một khu: theo giờ của khu đó, hoặc cả ngày khi trời báo sương mù."""
    data = get_game_data()
    zone = data.zones.get(map_id or "")
    if zone is None or not zone.fog_level:
        return 0.0
    env = data.environment
    foggy = hour_in_ranges(game_clock(now, env).hour_float, zone.fog_hours) or WeatherTimeline(env).variant_at(now).id == "fog"
    return zone.fog_level if foggy else 0.0


# ---------- Điểm câu ----------
def spot_at(world: WorldConfig, x: float, y: float) -> FishingSpot | None:
    s = world.tile_size
    return get_game_data().zones.spot_at(world.map_id, x / s, y / s)


def spot_stock(db: Session, character_id: int, spot: FishingSpot, now: datetime) -> int:
    """Đàn cá còn lại: đầy dần theo thời gian kể từ lần câu gần nhất."""
    row = db.get(SpotStock, (character_id, spot.id))
    if row is None:
        return spot.stock
    grown = int((now - row.updated_at).total_seconds() // (spot.regen_minutes * 60))
    return min(spot.stock, row.stock + max(0, grown))


def take_from_spot(db: Session, character_id: int, spot: FishingSpot, now: datetime) -> None:
    """Vừa câu được một con ở điểm này."""
    left = spot_stock(db, character_id, spot, now)
    row = db.get(SpotStock, (character_id, spot.id))
    if row is None:
        row = SpotStock(character_id=character_id, spot_id=spot.id, stock=left, caught=0, updated_at=now)
        db.add(row)
    elif left >= spot.stock:
        row.updated_at = now
    else:
        # Giữ phần thời gian lẻ để đàn cá vẫn đầy lại đúng nhịp
        row.updated_at += timedelta(minutes=spot.regen_minutes * max(0, left - row.stock))
    row.stock, row.caught = max(0, left - 1), row.caught + 1


# ---------- Khu vực ----------
def is_unlocked(db: Session, character_id: int, zone: ZoneDef) -> bool:
    return zone.unlock_price == 0 or db.get(ZoneUnlock, (character_id, zone.id)) is not None


def list_zones(db: Session, user: User) -> dict[str, Any]:
    from app.services.character_service import get_character
    from app.services.progression import get_skills

    data, now = get_game_data(), clock.utcnow()
    character = get_character(db, user)
    level = get_skills(db, character.id)["fishing"].level
    return {"zones": [{
        "id": z.id, "name": z.name, "kind": z.kind,
        "unlocked": is_unlocked(db, character.id, z),
        "level_ok": level >= z.fishing_level,
        "fog": fog_at(z.id, now),
        "here": character.map_id == z.id,
        "spots": [{"id": s.id, "name": s.name, "stock": spot_stock(db, character.id, s, now), "max": s.stock}
                  for s in data.zones.fishing_spots if s.map == z.id],
    } for z in data.zones.zones]}
