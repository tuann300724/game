"""Từng con cá đang giữ: cân nặng, độ tươi, giá. Túi và kho vẫn đếm theo loại; phần riêng của mỗi con nằm ở bảng fish_catches.

Bán, cất kho, thả ao đều lấy con kém tươi nhất trước. Cá lấy từ kho ra không còn dòng riêng nên tính giá gốc.
"""
from __future__ import annotations

import math
from datetime import datetime
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.models import CharacterTackle, FishCatch
from app.services import clock
from app.services.angling_config import TackleDef
from app.services.game_data import FishDef, get_game_data

FISH = "fish_"


def rounded(value: float) -> int:
    """Làm tròn nửa lên, giống Math.round ở client, để giá hiện trước khi bán khớp từng xu."""
    return math.floor(value + 0.5)


# ---------- Phụ kiện ----------
def best_tackle(db: Session, character_id: int) -> dict[str, TackleDef]:
    """Món tốt nhất mỗi loại đang có: {kind: món}."""
    owned = set(db.scalars(select(CharacterTackle.tackle_id).where(CharacterTackle.character_id == character_id)))
    best: dict[str, TackleDef] = {}
    for t in get_game_data().fish.tackle:
        if t.id in owned and (t.kind not in best or t.level > best[t.kind].level):
            best[t.kind] = t
    return best


def _fresh_minutes(db: Session, character_id: int, place: str) -> float:
    rules = get_game_data().fish.freshness
    if place == "hold":
        return rules.ice_minutes
    cooler = best_tackle(db, character_id).get("cooler")
    return min(rules.ice_minutes, rules.bag_minutes * (cooler.fresh_mult if cooler else 1))


# ---------- Độ tươi và giá ----------
def freshness_at(row: FishCatch, now: datetime, minutes: float) -> float:
    passed = max(0.0, (now - row.fresh_at).total_seconds()) / 60
    return max(0.0, row.freshness - passed / minutes)


def size_mult(fish: FishDef, kg: float) -> float:
    """Con to bán được giá hơn con nhỏ cùng loài."""
    lo, hi = fish.kg
    small, big = get_game_data().fish.config.price_by_size
    return small + (big - small) * min(1.0, max(0.0, (kg - lo) / (hi - lo)))


def unit_value(fish: FishDef, kg: float, freshness: float) -> int:
    return max(1, rounded(fish.price * size_mult(fish, kg) * get_game_data().fish.freshness.tier(freshness).price_mult))


def units(db: Session, character_id: int, place: str = "bag") -> dict[str, list[dict[str, Any]]]:
    """{mã cá: [từng con, kém tươi nhất trước]} với cân nặng, độ tươi và giá gốc lúc này (chưa nhân giá thu mua của tiệm)."""
    data, now = get_game_data(), clock.utcnow()
    rows = list(db.scalars(select(FishCatch).where(FishCatch.character_id == character_id, FishCatch.place == place)
                           .execution_options(populate_existing=True)))
    if not rows:
        return {}
    minutes, by_id = _fresh_minutes(db, character_id, place), data.fish.fish_by_id()
    out: dict[str, list[dict[str, Any]]] = {}
    for r in rows:
        fish = by_id.get(r.item_code.removeprefix(FISH))
        if fish is None:
            continue
        fresh = freshness_at(r, now, minutes)
        out.setdefault(r.item_code, []).append({
            "id": r.id, "kg": r.kg, "length": r.length, "freshness": round(fresh, 3),
            "state": data.fish.freshness.tier(fresh).name, "value": unit_value(fish, r.kg, fresh)})
    for group in out.values():
        group.sort(key=lambda u: (u["freshness"], u["id"]))
    return out


# ---------- Khối lượng ----------
def extra_kg(db: Session, character_id: int, place: str = "bag") -> float:
    """Chênh lệch so với khối lượng trung bình của loài mà túi/thùng đá đã tính theo số con."""
    weights = get_game_data().carry.weights_kg
    rows = db.execute(select(FishCatch.item_code, func.sum(FishCatch.kg), func.count())
                      .where(FishCatch.character_id == character_id, FishCatch.place == place).group_by(FishCatch.item_code))
    return sum(kg - weights.get(code, 0) * n for code, kg, n in rows)


# ---------- Thay đổi (chưa commit) ----------
def add(db: Session, character_id: int, fish: FishDef, length: float, kg: float, place: str, now: datetime) -> None:
    db.add(FishCatch(character_id=character_id, item_code=f"{FISH}{fish.id}", place=place, length=length, kg=kg, freshness=1.0,
                     fresh_at=now, caught_at=now))
    db.flush()


def take(db: Session, character_id: int, item_code: str, qty: int, place: str = "bag") -> list[dict[str, Any]]:
    """Bớt qty con khỏi chỗ đang giữ, kém tươi nhất trước. Trả về các con có dòng riêng vừa lấy."""
    if not item_code.startswith(FISH) or qty <= 0:
        return []
    taken = units(db, character_id, place).get(item_code, [])[:qty]
    if taken:
        db.execute(delete(FishCatch).where(FishCatch.id.in_([u["id"] for u in taken])), execution_options={"synchronize_session": False})
    return taken


def move_to_bag(db: Session, character_id: int, item_code: str, qty: int, now: datetime) -> None:
    """Chuyển cá từ thùng đá vào túi, con tươi nhất ở lại thùng sau cùng; chốt độ tươi đã mất khi còn trên đá."""
    minutes = _fresh_minutes(db, character_id, "hold")
    ids = [u["id"] for u in units(db, character_id, "hold").get(item_code, [])[:qty]]
    for row in db.scalars(select(FishCatch).where(FishCatch.id.in_(ids))):
        row.freshness, row.fresh_at, row.place = freshness_at(row, now, minutes), now, "bag"
    db.flush()
