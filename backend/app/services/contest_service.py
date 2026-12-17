"""Giải câu cá hằng tuần: ghi danh, xếp hạng con cá nặng nhất, trao giải qua hộp quà (số liệu ở data/contests.json).

Tuần bắt đầu 0 giờ thứ Hai theo giờ của đảo. Chủ đề xoay vòng theo số tuần nên mọi server tính ra như nhau.
Trao giải không cần hẹn giờ: lần đầu có người xem bảng, ghi danh hay câu cá sau khi tuần kết thúc thì giải cũ được chốt.
"""
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Character, ContestEntry, Gift, User, WeeklyContest
from app.services import clock
from app.services.angling_config import ContestTheme
from app.services.errors import GameError
from app.services.game_data import FishDef, get_game_data

_MONDAY = datetime(2025, 12, 29)  # một thứ Hai làm mốc, theo giờ đảo


def week_of(now: datetime) -> int:
    local = now + timedelta(hours=get_game_data().environment.clock.utc_offset_hours)
    return (local - _MONDAY).days // 7


def week_bounds(week: int) -> tuple[datetime, datetime]:
    start = _MONDAY + timedelta(days=7 * week) - timedelta(hours=get_game_data().environment.clock.utc_offset_hours)
    return start, start + timedelta(days=7)


def theme_of(week: int) -> ContestTheme:
    themes = get_game_data().contests.themes
    return themes[week % len(themes)]


def counts(theme: ContestTheme, location: str) -> bool:
    """Cá câu ở địa điểm này có được tính cho chủ đề không."""
    areas = {a.id: a.locations for a in get_game_data().fish.areas}
    return location in theme.locations or any(location in areas[a] for a in theme.areas)


def current(db: Session, now: datetime) -> WeeklyContest:
    """Giải của tuần này, mở mới nếu chưa có (chưa commit). Đồng thời chốt các giải đã hết hạn."""
    settle(db, now)
    week = week_of(now)
    row = db.get(WeeklyContest, week)
    if row is None:
        start, end = week_bounds(week)
        try:
            with db.begin_nested():
                db.add(WeeklyContest(week=week, theme=theme_of(week).id, starts_at=start, ends_at=end))
        except IntegrityError:
            pass  # người khác vừa mở giải này
        row = db.get(WeeklyContest, week)
    return row


def _ranking(db: Session, week: int) -> list[ContestEntry]:
    """Nặng hơn xếp trên; bằng nhau thì ai câu trước xếp trên."""
    return list(db.scalars(select(ContestEntry).where(ContestEntry.week == week, ContestEntry.kg > 0)
                           .order_by(ContestEntry.kg.desc(), ContestEntry.caught_at, ContestEntry.character_id)))


def settle(db: Session, now: datetime) -> None:
    """Trao giải các tuần đã kết thúc (chưa commit). Điều kiện nằm trong câu UPDATE nên mỗi tuần chỉ trao một lần."""
    cfg = get_game_data().contests
    for week in list(db.scalars(select(WeeklyContest.week).where(WeeklyContest.paid_at.is_(None), WeeklyContest.ends_at <= now))):
        hit = db.execute(update(WeeklyContest).where(WeeklyContest.week == week, WeeklyContest.paid_at.is_(None)).values(paid_at=now))
        if not hit.rowcount:
            continue
        theme = cfg.theme(db.get(WeeklyContest, week).theme)
        for rank, entry in enumerate(_ranking(db, week), start=1):
            entry.rank = rank
            prize = cfg.prize(rank)
            if prize:
                db.add(Gift(character_id=entry.character_id, message=f"Hạng {rank} {theme.name}: con cá {entry.kg:g} kg. Chúc mừng bạn!",
                            coins=prize.coins, items=[{"kind": "item", "code": c, "qty": q} for c, q in prize.items.items()],
                            author="Ban tổ chức", created_at=now))
    db.flush()


def submit(db: Session, character_id: int, fish: FishDef, kg: float, location: str, now: datetime) -> bool:
    """Tính con vừa câu cho giải tuần này (chưa commit). Trả về True nếu đây là con nặng nhất của mình trong giải."""
    contest = current(db, now)
    entry = db.get(ContestEntry, (contest.week, character_id))
    if entry is None or kg <= entry.kg or not counts(get_game_data().contests.theme(contest.theme), location):
        return False
    entry.kg, entry.fish_id, entry.caught_at = kg, fish.id, now
    db.flush()
    return True


def join(db: Session, user: User) -> dict[str, Any]:
    from app.services.character_service import get_character
    from app.services.inventory_service import change_coins, lock_character
    from app.services.progression import get_skills

    cfg = get_game_data().contests
    character = get_character(db, user)
    lock_character(db, character.id)
    db.refresh(character, ["coins"])
    now = clock.utcnow()
    contest = current(db, now)
    if db.get(ContestEntry, (contest.week, character.id)) is not None:
        raise GameError("CONTEST_JOINED", "Bạn đã ghi danh giải tuần này rồi.", 409)
    if get_skills(db, character.id)["fishing"].level < cfg.min_fishing_level:
        raise GameError("SKILL_TOO_LOW", f"Giải đấu cần Câu cá cấp {cfg.min_fishing_level}.", 409)
    if cfg.entry_fee:
        change_coins(db, character, -cfg.entry_fee, "contest_entry", ref=f"week:{contest.week}")
    db.add(ContestEntry(week=contest.week, character_id=character.id, joined_at=now, kg=0))
    db.commit()
    return {"message": f"🏆 Đã ghi danh {cfg.theme(contest.theme).name}! Từ giờ con cá nặng nhất của bạn được tính.", **view(db, user)}


def _rows(db: Session, week: int, limit: int, me: int) -> list[dict[str, Any]]:
    entries = _ranking(db, week)[:limit]
    names = dict(db.execute(select(Character.id, Character.name).where(Character.id.in_([e.character_id for e in entries]))).all())
    by_id = get_game_data().fish.fish_by_id()
    return [{"rank": i, "character_id": e.character_id, "name": names.get(e.character_id, "?"), "kg": e.kg, "is_me": e.character_id == me,
             "fish_id": e.fish_id, "fish_name": by_id[e.fish_id].name if e.fish_id in by_id else "?"} for i, e in enumerate(entries, start=1)]


def view(db: Session, user: User) -> dict[str, Any]:
    """Giải tuần này, hạng của mình, và kết quả tuần trước."""
    from app.services.character_service import get_character

    cfg, now = get_game_data().contests, clock.utcnow()
    me = get_character(db, user).id
    contest = current(db, now)
    db.commit()
    entry = db.get(ContestEntry, (contest.week, me))
    rank = next((i for i, e in enumerate(_ranking(db, contest.week), start=1) if e.character_id == me), None)
    last = db.get(WeeklyContest, contest.week - 1)
    theme = cfg.theme(contest.theme)
    return {"contest": {
        "theme": {"id": theme.id, "name": theme.name, "desc": theme.desc, "icon": theme.icon},
        "ends_at": contest.ends_at.isoformat() + "Z",
        "entry_fee": cfg.entry_fee, "min_fishing_level": cfg.min_fishing_level,
        "joined": entry is not None, "my_kg": entry.kg if entry else 0, "my_rank": rank,
        "rows": _rows(db, contest.week, cfg.top_size, me),
        "prizes": [p.model_dump() for p in cfg.prizes],
        "last_week": {"name": cfg.theme(last.theme).name, "rows": _rows(db, last.week, 3, me)} if last else None,
        "next_theme": theme_of(contest.week + 1).name,
    }}
