"""Bảng xếp hạng có cache trong bộ nhớ (TTL theo data/realtime.json) để không truy vấn nặng mỗi lần mở.

Top N được cache; hạng của chính người xem tính bằng một truy vấn COUNT trên cột có index.
"""
from __future__ import annotations

import threading
import time
from typing import Any

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.models import Character, CharacterSkill, House, User
from app.services import character_service
from app.services.errors import GameError
from app.services.game_data import get_game_data

_cache: dict[str, tuple[float, list[dict[str, Any]]]] = {}
_lock = threading.Lock()


def clear_cache() -> None:
    with _lock:
        _cache.clear()


def _top(db: Session, kind: str, size: int) -> list[dict[str, Any]]:
    if kind == "coins":
        q = select(Character.id, Character.name, Character.coins).order_by(Character.coins.desc(), Character.id)
        return [{"character_id": i, "name": n, "value": v} for i, n, v in db.execute(q.limit(size))]
    if kind == "level":
        q = select(Character.id, Character.name, Character.level, Character.exp).order_by(
            Character.level.desc(), Character.exp.desc(), Character.id)
        return [{"character_id": i, "name": n, "value": lv, "sub": e} for i, n, lv, e in db.execute(q.limit(size))]
    if kind in ("fishing", "farming"):
        q = (select(Character.id, Character.name, CharacterSkill.level, CharacterSkill.exp)
             .join(CharacterSkill, CharacterSkill.character_id == Character.id)
             .where(CharacterSkill.skill_code == kind)
             .order_by(CharacterSkill.level.desc(), CharacterSkill.exp.desc(), Character.id))
        return [{"character_id": i, "name": n, "value": lv, "sub": e} for i, n, lv, e in db.execute(q.limit(size))]
    q = (select(Character.id, Character.name, House.beauty_score, House.id)
         .join(House, House.owner_id == Character.id)
         .order_by(House.beauty_score.desc(), House.id))
    return [{"character_id": i, "name": n, "value": v, "house_id": h} for i, n, v, h in db.execute(q.limit(size))]


def _my_rank(db: Session, kind: str, me: Character) -> tuple[int | None, int | None]:
    if kind == "coins":
        better = db.scalar(select(func.count()).select_from(Character).where(Character.coins > me.coins))
        return better + 1, me.coins
    if kind == "level":
        better = db.scalar(select(func.count()).select_from(Character).where(
            or_(Character.level > me.level, and_(Character.level == me.level, Character.exp > me.exp))))
        return better + 1, me.level
    if kind in ("fishing", "farming"):
        mine = db.get(CharacterSkill, (me.id, kind))
        if mine is None:
            return None, None
        better = db.scalar(select(func.count()).select_from(CharacterSkill).where(
            CharacterSkill.skill_code == kind,
            or_(CharacterSkill.level > mine.level, and_(CharacterSkill.level == mine.level, CharacterSkill.exp > mine.exp))))
        return better + 1, mine.level
    house = db.scalar(select(House).where(House.owner_id == me.id))
    if house is None:
        return None, None
    better = db.scalar(select(func.count()).select_from(House).where(House.beauty_score > house.beauty_score))
    return better + 1, house.beauty_score


def leaderboard(db: Session, user: User, kind: str) -> dict[str, Any]:
    cfg = get_game_data().realtime.leaderboard
    if kind not in cfg.kinds:
        raise GameError("UNKNOWN_BOARD", "Bảng xếp hạng không tồn tại.", 404)
    now = time.monotonic()
    with _lock:
        hit = _cache.get(kind)
    if hit and hit[0] > now:
        rows, cached = hit[1], True
    else:
        rows, cached = _top(db, kind, cfg.size), False
        with _lock:
            _cache[kind] = (now + cfg.cache_seconds, rows)
    me = character_service.get_character(db, user)
    rank, value = _my_rank(db, kind, me)
    return {
        "kind": kind,
        "name": cfg.kinds[kind].name,
        "unit": cfg.kinds[kind].unit,
        "rows": [{"rank": i + 1, **r, "is_me": r["character_id"] == me.id} for i, r in enumerate(rows)],
        "me": {"rank": rank, "value": value},
        "cached": cached,
        "cache_seconds": cfg.cache_seconds,
    }
