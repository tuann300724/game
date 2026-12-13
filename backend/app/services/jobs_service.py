"""Việc làm ở Thành phố Mây Xanh. Server giao việc, tính giờ, chấm kết quả và trả lương; client chỉ gửi vị trí và lựa chọn.

Mỗi lượt là một dòng job_shifts. Nhận việc là tính một lượt trong ngày (kể cả khi trễ giờ), làm xong mới được trả lương.
"""
from __future__ import annotations

import math
import random
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.models import Character, JobProgress, JobShift, User, WardrobeItem
from app.services import character_service, clock, progress_service, wardrobe_service
from app.services.errors import GameError
from app.services.game_data import CITY_MAP, JobRank, get_game_data
from app.services.interaction import ActionContext, begin_action
from app.services.inventory_service import change_coins, lock_character
from app.services.progression import add_character_exp

rng = random.SystemRandom()
TEA_PARTS = ("tea", "topping", "ice")


# ---------- Hàm thuần ----------
def delivery_seconds(tiles: float) -> float:
    cfg = get_game_data().jobs.delivery
    return cfg.base_seconds + cfg.seconds_per_tile * tiles


def speed_score(used: float, limit: float, fast_share: float) -> float:
    """1 khi xong trong phần thời gian đầu (fast_share), giảm đều về 0 lúc hết giờ."""
    return min(1.0, max(0.0, (limit - used) / (limit * (1 - fast_share))))


def delivery_pay(tiles: float, speed: float, rank: JobRank) -> int:
    cfg = get_game_data().jobs.delivery
    return round((cfg.base_pay + cfg.pay_per_tile * tiles) * (1 + cfg.fast_bonus * speed) * rank.pay_mult)


def count_correct(orders: list[dict[str, str]], drinks: list[dict[str, str]]) -> int:
    """Số phần pha đúng (trà, topping, đá), so từng ly theo thứ tự khách."""
    return sum(order[part] == drink.get(part) for order, drink in zip(orders, drinks) for part in TEA_PARTS)


def milk_tea_pay(correct: int, parts: int, speed: float, rank: JobRank) -> int:
    """Tiền công theo số phần đúng; tiền tip theo cả độ đúng lẫn độ nhanh."""
    cfg = get_game_data().jobs.milk_tea
    return round((cfg.pay_per_part * correct + cfg.tip_max * (correct / parts) ** 2 * speed) * rank.pay_mult)


# ---------- Truy cập DB ----------
def _today(now: datetime):
    data = get_game_data()
    return progress_service.day_key(now, data.environment.clock.utc_offset_hours, data.quests.settings.reset_hour)


def _completed(db: Session, character_id: int, job: str) -> int:
    row = db.get(JobProgress, (character_id, job))
    return row.completed if row else 0


def _active(db: Session, character_id: int, now: datetime) -> JobShift | None:
    """Lượt đang làm. Lượt đã quá giờ thì khép lại."""
    active = None
    for shift in db.scalars(select(JobShift).where(JobShift.character_id == character_id, JobShift.status == "active")):
        if shift.expires_at <= now:
            shift.status, shift.finished_at = "late", shift.expires_at
        else:
            active = shift
    return active


def _turns_used(db: Session, character_id: int, job: str, now: datetime) -> int:
    return db.scalar(select(func.count()).select_from(JobShift).where(
        JobShift.character_id == character_id, JobShift.job == job, JobShift.day == _today(now))) or 0


def _shift_out(shift: JobShift) -> dict[str, Any]:
    return {"id": shift.id, "job": shift.job, "turn": shift.turn, "task": shift.task,
            "started_at": shift.started_at.isoformat() + "Z", "expires_at": shift.expires_at.isoformat() + "Z"}


def _job_out(db: Session, character_id: int, job: str, now: datetime) -> dict[str, Any]:
    cfg = get_game_data().jobs
    done = _completed(db, character_id, job)
    rank, after = cfg.rank_of(done), cfg.rank_after(done)
    return {
        "completed": done,
        "turns_left": max(0, cfg.daily_turns - _turns_used(db, character_id, job, now)),
        "rank": {"id": rank.id, "name": rank.name, "pay_mult": rank.pay_mult},
        "next_rank": after and {"id": after.id, "name": after.name, "turns_needed": after.turns - done},
    }


def board(db: Session, user: User) -> dict[str, Any]:
    """Bảng việc: lượt còn lại hôm nay, bậc nghề và lượt đang làm dở (nếu có)."""
    data = get_game_data()
    now = clock.utcnow()
    character = character_service.get_character(db, user)
    active = _active(db, character.id, now)
    reset = progress_service.next_reset(now, data.environment.clock.utc_offset_hours, data.quests.settings.reset_hour)
    out = {
        "jobs": {job: _job_out(db, character.id, job, now) for job in data.jobs.jobs},
        "active": _shift_out(active) if active else None,
        "resets_at": reset.isoformat() + "Z",
    }
    db.commit()
    return out


def _at(db: Session, user: User, x: float, y: float, building: str | None) -> ActionContext:
    """Khóa nhân vật tới khi commit (hai lần bấm chạy lần lượt) rồi kiểm tra đang đứng ở cửa tòa nhà."""
    data = get_game_data()
    ctx = begin_action(db, user, x, y, cooldown="job", map_id=CITY_MAP)
    character = ctx.character
    if building is not None:
        door = data.city.building_door(building)
        if math.hypot(character.pos_x - door[0], character.pos_y - door[1]) > data.jobs.reach_px:
            raise GameError("TOO_FAR", f"Hãy tới trước cửa {building} nhé.", 409)
    lock_character(db, character.id)
    db.refresh(character)
    return ctx


# ---------- Nhận việc ----------
def _delivery_task(db: Session, character_id: int) -> tuple[dict[str, Any], float]:
    cfg = get_game_data().jobs.delivery
    last = db.scalar(select(JobShift).where(JobShift.character_id == character_id, JobShift.job == "delivery")
                     .order_by(JobShift.id.desc()).limit(1))
    # Không giao hai lần liền tới cùng một chỗ
    places = [d for d in cfg.destinations if not last or d != last.task.get("to")]
    to = rng.choice(places)
    tiles = get_game_data().delivery_tiles[to]
    return {"to": to, "parcel": rng.choice(cfg.parcels), "tiles": round(tiles, 1)}, delivery_seconds(tiles)


def _milk_tea_task() -> tuple[dict[str, Any], float]:
    cfg = get_game_data().jobs.milk_tea
    orders = [{"guest": guest, "tea": rng.choice(cfg.teas).id, "topping": rng.choice(cfg.toppings).id, "ice": rng.choice(cfg.ices).id}
              for guest in rng.sample(cfg.guests, cfg.customers)]
    return {"orders": orders}, cfg.seconds


def start(db: Session, user: User, job: str, x: float, y: float) -> dict[str, Any]:
    cfg = get_game_data().jobs
    spec = cfg.jobs.get(job)
    if spec is None:
        raise GameError("UNKNOWN_JOB", "Không có việc này.", 404)
    ctx = _at(db, user, x, y, spec.building)
    character, now = ctx.character, ctx.now
    active = _active(db, character.id, now)
    if active is not None and active.job == job:  # bấm lại hay gửi lại vì mất mạng: trả về đúng lượt đang làm
        return {"message": "Bạn đang làm dở lượt này.", "shift": _shift_out(active)}
    if active is not None:
        raise GameError("JOB_BUSY", f"Bạn đang làm dở việc {cfg.jobs[active.job].name}, xong đã nhé.", 409)
    used = _turns_used(db, character.id, job, now)
    if used >= cfg.daily_turns:
        raise GameError("NO_TURNS_LEFT", f"Hôm nay bạn đã làm đủ {cfg.daily_turns} lượt, mai quay lại nhé!", 409)
    task, seconds = _delivery_task(db, character.id) if job == "delivery" else _milk_tea_task()
    shift = JobShift(character_id=character.id, job=job, day=_today(now), turn=used + 1, task=task,
                     started_at=now, expires_at=now + timedelta(seconds=seconds))
    db.add(shift)
    db.commit()
    message = f"Mang {task['parcel']} tới {task['to']} giúp mình nhé!" if job == "delivery" else "Khách tới rồi, pha trà thôi!"
    return {"message": message, "shift": _shift_out(shift)}


def active_delivery(db: Session, character_id: int, now: datetime) -> JobShift | None:
    """Chuyến giao hàng đang tính giờ (nếu có)."""
    shift = _active(db, character_id, now)
    return shift if shift is not None and shift.job == "delivery" else None


def cancel(db: Session, user: User, shift_id: int) -> dict[str, Any]:
    """Bỏ lượt đang làm: không lương, lượt trong ngày vẫn tính là đã dùng."""
    character = character_service.get_character(db, user)
    closed = db.execute(
        update(JobShift).where(JobShift.id == shift_id, JobShift.character_id == character.id, JobShift.status == "active")
        .values(status="quit", finished_at=clock.utcnow()),
        execution_options={"synchronize_session": False})
    if not closed.rowcount:
        raise GameError("SHIFT_CLOSED", "Lượt này đã kết thúc rồi.", 409)
    db.commit()
    return {"message": "Đã hủy việc. Lượt này không có lương."}


# ---------- Hoàn thành ----------
def _grade(shift: JobShift, used: float, limit: float, rank: JobRank, drinks: list[dict[str, str]]) -> tuple[int, str]:
    """(lương, lời nhắn) của một lượt xong đúng giờ. Lương 0 = làm hỏng, không được tính lượt."""
    cfg = get_game_data().jobs
    if shift.job == "delivery":
        speed = speed_score(used, limit, cfg.delivery.fast_share)
        pay = delivery_pay(shift.task["tiles"], speed, rank)
        return pay, f"Đã giao xong, nhận {pay} xu!" + (" Nhanh quá, thưởng thêm đó!" if speed > 0.5 else "")
    orders = shift.task["orders"]
    parts = len(orders) * len(TEA_PARTS)
    correct = count_correct(orders, drinks)
    if correct < parts * cfg.milk_tea.min_correct_share:
        return 0, f"Chỉ đúng {correct}/{parts} phần nên khách không nhận. Lần sau nghe kỹ hơn nhé."
    pay = milk_tea_pay(correct, parts, speed_score(used, limit, cfg.milk_tea.fast_share), rank)
    return pay, f"Đúng {correct}/{parts} phần, nhận {pay} xu!" + (" Khách khen ngon lắm!" if correct == parts else "")


def finish(db: Session, user: User, shift_id: int, x: float, y: float, drinks: list[dict[str, str]]) -> dict[str, Any]:
    cfg = get_game_data().jobs
    shift = db.get(JobShift, shift_id)
    character = character_service.get_character(db, user)
    if shift is None or shift.character_id != character.id:
        raise GameError("SHIFT_NOT_FOUND", "Không tìm thấy lượt làm này.", 404)
    ctx = _at(db, user, x, y, shift.task["to"] if shift.job == "delivery" else cfg.jobs[shift.job].building)
    character, now = ctx.character, ctx.now
    used, limit = (now - shift.started_at).total_seconds(), (shift.expires_at - shift.started_at).total_seconds()
    late = now >= shift.expires_at
    done_before = _completed(db, character.id, shift.job)
    pay, message = (0, "Trễ giờ mất rồi! Lượt này không có lương, lần sau nhanh chân hơn nhé.") if late \
        else _grade(shift, used, limit, cfg.rank_of(done_before), drinks)
    # Chỉ lần khép lượt đầu tiên được tính, nên gửi trùng không nhận lương hai lần
    closed = db.execute(
        update(JobShift).where(JobShift.id == shift.id, JobShift.status == "active")
        .values(status="late" if late else "done" if pay else "failed", finished_at=now, pay=pay),
        execution_options={"synchronize_session": False})
    if not closed.rowcount:
        raise GameError("SHIFT_CLOSED", "Lượt này đã kết thúc rồi.", 409)
    if not pay:
        db.commit()
        return {"done": False, "pay": 0, "message": message, "notifications": []}

    change_coins(db, character, pay, "job_pay", ref=f"{shift.job}:{shift.id}")
    add_character_exp(character, cfg.exp_per_turn)
    rank_up = _add_turn(db, character, shift.job, done_before)
    notices = progress_service.record(db, character.id, "job_done", 1, tags={"job": shift.job})
    db.commit()
    return {"done": True, "pay": pay, "rank_up": rank_up, "message": message, "notifications": notices}


def _add_turn(db: Session, character: Character, job: str, done_before: int) -> dict[str, Any] | None:
    """Cộng một lượt; lên bậc thì tặng đồng phục của bậc mới."""
    cfg = get_game_data().jobs
    row = db.get(JobProgress, (character.id, job))
    if row is None:
        row = JobProgress(character_id=character.id, job=job, completed=0)
        db.add(row)
    row.completed = done_before + 1
    rank = cfg.rank_of(row.completed)
    if rank is cfg.rank_of(done_before):
        return None
    code = cfg.jobs[job].uniforms.get(rank.id)
    uniform = None
    if code:
        uniform = get_game_data().wear[code].name
        if db.scalar(select(WardrobeItem.item_code).where(
                WardrobeItem.character_id == character.id, WardrobeItem.item_code == code)) is None:
            wardrobe_service.grant(db, character.id, code)
    return {"rank": rank.name, "uniform": uniform}
