"""Nhiệm vụ hằng ngày do NPC giao + bộ đếm hoạt động + thành tựu tự mở khóa.

Luồng: các service nghiệp vụ gọi record(event, amount, tags) ngay trong transaction của chúng
(câu được cá, thu hoạch, bán hàng...). record() cộng bộ đếm, tăng tiến độ nhiệm vụ đã nhận khớp bộ lọc,
mở khóa thành tựu đạt ngưỡng và trả về danh sách thông báo để client hiện lên.
Ngày nhiệm vụ = ngày theo giờ địa phương (utc_offset của đảo) tính từ reset_hour → reset tự động mỗi ngày.
"""
from __future__ import annotations

import hashlib
import math
import random
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Achievement, Character, Quest, QuestProgress, User
from app.services import character_service, clock
from app.services.errors import GameError
from app.services.game_data import HUB_MAP, QuestDef, Reward, get_game_data
from app.services.interaction import begin_action
from app.services.inventory_service import add_item, change_coins
from app.services.npc_service import epoch_seconds, npc_position
from app.services.progression import add_character_exp

Notice = dict[str, Any]


# ---------------- Hàm thuần ----------------
def day_key(now: datetime, utc_offset_hours: float, reset_hour: int) -> date:
    """Ngày nhiệm vụ: đổi sang giờ địa phương rồi lùi reset_hour giờ."""
    return (now + timedelta(hours=utc_offset_hours) - timedelta(hours=reset_hour)).date()


def next_reset(now: datetime, utc_offset_hours: float, reset_hour: int) -> datetime:
    """Thời điểm (UTC) lần reset tiếp theo."""
    day = day_key(now, utc_offset_hours, reset_hour)
    local_next = datetime.combine(day + timedelta(days=1), datetime.min.time()) + timedelta(hours=reset_hour)
    return local_next - timedelta(hours=utc_offset_hours)


def pick_daily(quests: list[QuestDef], npc_id: str, day: date, character_id: int, n: int) -> list[QuestDef]:
    """Chọn n nhiệm vụ của NPC cho nhân vật trong ngày — tất định (cùng ngày cùng người luôn ra giống nhau)."""
    pool = sorted((q for q in quests if q.npc == npc_id), key=lambda q: q.id)
    seed = hashlib.sha256(f"{day.isoformat()}:{character_id}:{npc_id}".encode()).digest()
    return random.Random(int.from_bytes(seed[:8], "big")).sample(pool, min(n, len(pool)))


def quest_matches(q: QuestDef, event: str, tags: dict[str, str]) -> bool:
    if q.event != event:
        return False
    return all(tags.get(key) in allowed for key, allowed in q.filter.items())


# ---------------- Truy cập DB ----------------
def _today(now: datetime) -> date:
    data = get_game_data()
    return day_key(now, data.environment.clock.utc_offset_hours, data.quests.settings.reset_hour)


def ensure_today(db: Session, character_id: int, now: datetime) -> list[Quest]:
    """Lấy nhiệm vụ hôm nay; nếu chưa có thì NPC "giao" bộ mới (nhiệm vụ ngày cũ tự hết hạn)."""
    data = get_game_data()
    day = _today(now)
    rows = list(db.scalars(select(Quest).where(Quest.character_id == character_id, Quest.day == day)))
    if rows:
        return rows
    for npc in data.npcs.npcs:
        for q in pick_daily(data.quests.quests, npc.id, day, character_id, data.quests.settings.per_npc_per_day):
            row = Quest(character_id=character_id, quest_def_id=q.id, npc_id=npc.id, day=day, status="offered",
                        progress=0, target=q.count)
            db.add(row)
            rows.append(row)
    try:
        db.flush()
    except IntegrityError:  # hai request cùng tạo: lấy lại bản đã có
        db.rollback()
        rows = list(db.scalars(select(Quest).where(Quest.character_id == character_id, Quest.day == day)))
    return rows


def _stat_row(db: Session, character_id: int, key: str) -> QuestProgress:
    row = db.get(QuestProgress, (character_id, key))
    if row is None:
        row = QuestProgress(character_id=character_id, stat_key=key, value=0)
        db.add(row)
    return row


def grant_reward(db: Session, character: Character, reward: Reward, reason: str, ref: str) -> None:
    if reward.coins:
        change_coins(db, character, reward.coins, reason, ref=ref)
    if reward.exp:
        add_character_exp(character, reward.exp)
    for code, qty in reward.items.items():
        add_item(db, character.id, code, qty)


def check_achievements(db: Session, character_id: int) -> list[Notice]:
    data = get_game_data()
    stats = {r.stat_key: r.value for r in db.scalars(select(QuestProgress).where(QuestProgress.character_id == character_id))}
    unlocked = set(db.scalars(select(Achievement.achievement_id).where(Achievement.character_id == character_id)))
    notices: list[Notice] = []
    character: Character | None = None
    for a in data.achievements.achievements:
        if a.id in unlocked or stats.get(a.stat, 0) < a.threshold:
            continue
        db.add(Achievement(character_id=character_id, achievement_id=a.id, unlocked_at=clock.utcnow()))
        character = character or db.get(Character, character_id)
        grant_reward(db, character, a.reward, "achievement", a.id)
        notices.append({"type": "achievement", "id": a.id, "icon": a.icon, "title": a.name,
                        "message": f"Mở khóa thành tựu “{a.name}”! +{a.reward.coins} xu"})
    db.flush()
    return notices


def record(
    db: Session,
    character_id: int,
    event: str,
    amount: int = 1,
    tags: dict[str, str] | None = None,
    extra_stats: dict[str, int] | None = None,
) -> list[Notice]:
    """Ghi nhận một hoạt động: cộng bộ đếm, tăng tiến độ nhiệm vụ đã nhận, mở khóa thành tựu."""
    if amount <= 0:
        return []
    data = get_game_data()
    defs = data.quests.by_id()
    now = clock.utcnow()
    _stat_row(db, character_id, event).value += amount
    for key, value in (extra_stats or {}).items():
        _stat_row(db, character_id, key).value += value
    db.flush()

    notices: list[Notice] = []
    for q in ensure_today(db, character_id, now):
        qdef = defs.get(q.quest_def_id)
        if q.status != "accepted" or qdef is None or not quest_matches(qdef, event, tags or {}):
            continue
        q.progress = min(q.target, q.progress + amount)
        if q.progress >= q.target:
            q.status, q.completed_at = "completed", now
            notices.append({"type": "quest_completed", "id": q.id, "title": qdef.title,
                            "message": f"Hoàn thành nhiệm vụ “{qdef.title}”! Quay lại gặp NPC để nhận thưởng."})
    notices += check_achievements(db, character_id)
    return notices


def record_max(db: Session, character_id: int, key: str, value: int) -> list[Notice]:
    """Bộ đếm kiểu "giá trị lớn nhất từng đạt" (vd. điểm độ đẹp nhà)."""
    row = _stat_row(db, character_id, key)
    if value <= row.value:
        return []
    row.value = value
    db.flush()
    return check_achievements(db, character_id)


# ---------------- API nghiệp vụ ----------------
def _quest_view(q: Quest) -> dict[str, Any]:
    data = get_game_data()
    qdef = data.quests.by_id().get(q.quest_def_id)
    npc = data.npcs.by_id().get(q.npc_id)
    return {
        "id": q.id,
        "quest_id": q.quest_def_id,
        "title": qdef.title if qdef else q.quest_def_id,
        "npc_id": q.npc_id,
        "npc_name": npc.name if npc else q.npc_id,
        "npc_map": npc.map if npc else HUB_MAP,
        "status": q.status,
        "progress": q.progress,
        "target": q.target,
        "reward": qdef.reward.model_dump() if qdef else {},
    }


def list_quests(db: Session, user: User) -> dict[str, Any]:
    character = character_service.get_character(db, user)
    now = clock.utcnow()
    rows = ensure_today(db, character.id, now)
    db.commit()
    env = get_game_data().environment.clock
    reset = next_reset(now, env.utc_offset_hours, get_game_data().quests.settings.reset_hour)
    return {"quests": [_quest_view(q) for q in rows], "resets_at": reset.isoformat() + "Z"}


def _near_npc(character: Character, npc_id: str, now: datetime) -> None:
    data = get_game_data()
    npc = data.npcs.by_id().get(npc_id)
    if npc is None:
        raise GameError("NPC_NOT_FOUND", "Không tìm thấy NPC.", 404)
    x, y, _ = npc_position(npc, epoch_seconds(now), data.world.tile_size)
    reach = data.npcs.interact_reach_px + data.npcs.server_reach_slack_px
    if math.hypot(character.pos_x - x, character.pos_y - y) > reach:
        raise GameError("TOO_FAR", f"Hãy lại gần {npc.name} hơn nhé.", 409)


def _own_quest(db: Session, character_id: int, quest_id: int, now: datetime) -> Quest:
    q = db.scalar(select(Quest).where(Quest.id == quest_id).with_for_update())
    if q is None or q.character_id != character_id:
        raise GameError("QUEST_NOT_FOUND", "Không tìm thấy nhiệm vụ.", 404)
    if q.day != _today(now):
        raise GameError("QUEST_EXPIRED", "Nhiệm vụ này đã hết hạn từ hôm trước.", 409)
    return q


def _npc_map(db: Session, quest_id: int) -> str:
    """Bản đồ của NPC giao nhiệm vụ này (nhiệm vụ lạ thì cứ coi như ở Sảnh, bước sau sẽ báo lỗi)."""
    q = db.get(Quest, quest_id)
    npc = get_game_data().npcs.by_id().get(q.npc_id) if q else None
    return npc.map if npc else HUB_MAP


def accept_quest(db: Session, user: User, quest_id: int, x: float, y: float) -> dict[str, Any]:
    ctx = begin_action(db, user, x, y, cooldown="quest", map_id=_npc_map(db, quest_id))
    q = _own_quest(db, ctx.character.id, quest_id, ctx.now)
    _near_npc(ctx.character, q.npc_id, ctx.now)
    if q.status != "offered":
        raise GameError("QUEST_STATE", "Bạn đã nhận nhiệm vụ này rồi.", 409)
    q.status, q.accepted_at = "accepted", ctx.now
    db.commit()
    return {"message": f"Đã nhận nhiệm vụ “{_quest_view(q)['title']}”.", "quest": _quest_view(q)}


def claim_quest(db: Session, user: User, quest_id: int, x: float, y: float) -> dict[str, Any]:
    ctx = begin_action(db, user, x, y, cooldown="quest", map_id=_npc_map(db, quest_id))
    q = _own_quest(db, ctx.character.id, quest_id, ctx.now)
    _near_npc(ctx.character, q.npc_id, ctx.now)
    if q.status != "completed":
        raise GameError("QUEST_STATE", "Nhiệm vụ chưa hoàn thành hoặc đã nhận thưởng.", 409)
    qdef = get_game_data().quests.by_id()[q.quest_def_id]
    grant_reward(db, ctx.character, qdef.reward, "quest_reward", q.quest_def_id)
    q.status, q.claimed_at = "claimed", ctx.now
    notices = record(db, ctx.character.id, "quests_claimed", 1)
    db.commit()
    return {"message": f"Nhận thưởng: +{qdef.reward.coins} xu, +{qdef.reward.exp} EXP!", "quest": _quest_view(q),
            "notifications": notices}


def list_achievements(db: Session, user: User) -> dict[str, Any]:
    character = character_service.get_character(db, user)
    # Mở các thành tựu đã đủ điều kiện (vd. bộ đếm được bù sau nâng cấp) — idempotent
    notices = check_achievements(db, character.id)
    db.commit()
    stats = {r.stat_key: r.value for r in db.scalars(select(QuestProgress).where(QuestProgress.character_id == character.id))}
    unlocked = {a.achievement_id: a.unlocked_at for a in db.scalars(select(Achievement).where(Achievement.character_id == character.id))}
    return {"achievements": [
        {"id": a.id, "name": a.name, "description": a.description, "icon": a.icon,
         "progress": min(stats.get(a.stat, 0), a.threshold), "threshold": a.threshold,
         "unlocked": a.id in unlocked,
         "unlocked_at": unlocked[a.id].isoformat() + "Z" if a.id in unlocked else None,
         "reward": a.reward.model_dump()}
        for a in get_game_data().achievements.achievements
    ], "notifications": notices}
