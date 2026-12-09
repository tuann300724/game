"""Làm nông: cuốc đất -> gieo hạt -> tưới -> cây lớn theo thời gian thực -> thu hoạch.

Cây lớn theo timestamp nên vẫn lớn khi người chơi offline. Mỗi khi đọc/thao tác,
server "quyết toán" quãng thời gian từ lần trước đến hiện tại:
- Đất ẩm (trong wet_duration sau khi tưới, hoặc đang mưa): lớn tốc độ 100%.
- Đất khô: lớn chậm (dry_growth_rate); khô liên tục quá wither_after thì cây héo.
- Mưa tự tưới: suốt thời gian mưa đất ẩm, và còn ẩm thêm wet_duration sau khi tạnh.
- Cây đã chín thì không héo nữa (chờ người chơi thu hoạch).
"""
from __future__ import annotations

import math
import random
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Protocol

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Character, FarmPlot, User
from app.services import character_service, clock
from app.services.environment import WeatherTimeline
from app.services.errors import GameError
from app.services.game_data import HOME_MAP, CropDef, FarmingRules, get_game_data
from app.services.interaction import begin_action, distance_to_rect
from app.services.inventory_service import add_item, remove_item
from app.services.progress_service import record
from app.services.progression import add_character_exp, add_skill_exp, get_skills
from app.services.vitals_service import spend

rng: random.Random = random.SystemRandom()


class Timeline(Protocol):
    """Nguồn thời tiết theo thời gian (WeatherTimeline thật hoặc bản giả trong test)."""

    def weather_at(self, t: datetime) -> str: ...

    def next_change(self, t: datetime) -> datetime: ...


@dataclass
class GrowthState:
    """Phần trạng thái ô ruộng cần cho việc tính phát triển (tách khỏi ORM để test thuần)."""

    state: str
    growth_minutes: float
    growth_updated_at: datetime
    wet_until: datetime
    withered_at: datetime | None = None


def _minutes(a: datetime, b: datetime) -> float:
    return max(0.0, (b - a).total_seconds() / 60)


def settle_growth(g: GrowthState, crop: CropDef, rules: FarmingRules, now: datetime, timeline: Timeline) -> GrowthState:
    """Tính phát triển của cây từ g.growth_updated_at tới now. Trả về chính g đã cập nhật."""
    if g.state != "planted" or now <= g.growth_updated_at:
        return g
    target = crop.grow_minutes
    wet_span = timedelta(minutes=rules.wet_duration_minutes)
    wither_span = timedelta(minutes=rules.wither_after_minutes)
    t = g.growth_updated_at

    while t < now and g.growth_minutes < target:
        seg_end = min(now, timeline.next_change(t))
        if timeline.weather_at(t) == "rain":
            # Mưa: đất ẩm suốt đoạn này và còn ẩm thêm sau khi tạnh
            g.growth_minutes = min(target, g.growth_minutes + _minutes(t, seg_end))
            g.wet_until = max(g.wet_until, seg_end + wet_span)
            t = seg_end
            continue

        if g.wet_until > t:
            wet_end = min(seg_end, g.wet_until)
            g.growth_minutes = min(target, g.growth_minutes + _minutes(t, wet_end))
            t = wet_end
            if g.growth_minutes >= target or t >= seg_end:
                continue

        # Đoạn đất khô [t, seg_end): đếm thời gian khô liên tục từ lúc hết ẩm
        wither_at = g.wet_until + wither_span
        dry_end = min(seg_end, wither_at)
        if dry_end > t:
            g.growth_minutes = min(target, g.growth_minutes + _minutes(t, dry_end) * rules.dry_growth_rate)
        if g.growth_minutes >= target:
            break
        if wither_at <= seg_end:
            g.state = "withered"
            g.withered_at = max(wither_at, t)
            break
        t = seg_end

    g.growth_updated_at = now
    return g


def stage_index(growth_minutes: float, crop: CropDef) -> int:
    """Giai đoạn hiện tại: 0..n-1, giai đoạn cuối = chín (chỉ khi đủ thời gian)."""
    n = len(crop.stages)
    if growth_minutes >= crop.grow_minutes:
        return n - 1
    return min(n - 2, math.floor(growth_minutes / crop.grow_minutes * (n - 1)))


# ---------------- Truy cập ORM ----------------
def _settle_plot(plot: FarmPlot, now: datetime, timeline: Timeline) -> None:
    if plot.state != "planted" or plot.crop_id is None:
        return
    crop = get_game_data().crops.crop_by_id().get(plot.crop_id)
    if crop is None:
        return
    g = GrowthState(
        state=plot.state,
        growth_minutes=plot.growth_minutes,
        growth_updated_at=plot.growth_updated_at or now,
        wet_until=plot.wet_until or plot.planted_at or now,
        withered_at=plot.withered_at,
    )
    settle_growth(g, crop, get_game_data().crops.config, now, timeline)
    plot.state = g.state
    plot.growth_minutes = g.growth_minutes
    plot.growth_updated_at = g.growth_updated_at
    plot.wet_until = g.wet_until
    plot.withered_at = g.withered_at


def plot_view(plot: FarmPlot, now: datetime, raining: bool) -> dict[str, Any]:
    data = get_game_data()
    crop = data.crops.crop_by_id().get(plot.crop_id) if plot.crop_id else None
    wet = raining or (plot.wet_until is not None and plot.wet_until > now)
    view: dict[str, Any] = {
        "tile_x": plot.tile_x,
        "tile_y": plot.tile_y,
        "state": plot.state,
        "wet": wet,
        "crop_id": plot.crop_id,
    }
    if crop and plot.state in ("planted", "withered"):
        idx = stage_index(plot.growth_minutes, crop)
        ready = plot.state == "planted" and plot.growth_minutes >= crop.grow_minutes
        view.update(
            crop_name=crop.name,
            stage=idx,
            stage_count=len(crop.stages),
            stage_name="Đã héo" if plot.state == "withered" else crop.stages[idx],
            progress=round(min(1.0, plot.growth_minutes / crop.grow_minutes), 4),
            ready=ready,
            minutes_left=0 if ready else round(crop.grow_minutes - plot.growth_minutes, 1),
        )
    return view


def _is_farm_tile(tx: int, ty: int) -> bool:
    return get_game_data().home.tile_char(tx, ty) == "F"


def _plot(db: Session, character_id: int, tx: int, ty: int, lock: bool = False) -> FarmPlot | None:
    q = select(FarmPlot).where(FarmPlot.character_id == character_id, FarmPlot.tile_x == tx, FarmPlot.tile_y == ty)
    if lock:
        q = q.with_for_update()
    return db.scalar(q)


def _require_reach(character: Character, tx: int, ty: int) -> None:
    data = get_game_data()
    if not _is_farm_tile(tx, ty):
        raise GameError("NOT_FARMLAND", "Ô này không phải đất ruộng.", 409)
    s = data.home.tile_size
    if distance_to_rect(character.pos_x, character.pos_y, tx * s, ty * s, s, s) > data.crops.config.reach_px:
        raise GameError("TOO_FAR", "Lại gần ô đất hơn chút nữa nhé.", 409)


def get_farm(db: Session, user: User) -> dict[str, Any]:
    character = character_service.get_character(db, user)
    now = clock.utcnow()
    timeline = WeatherTimeline(get_game_data().environment)
    plots = list(db.scalars(select(FarmPlot).where(FarmPlot.character_id == character.id)))
    for p in plots:
        _settle_plot(p, now, timeline)
    db.commit()
    raining = timeline.weather_at(now) == "rain"
    return {"plots": [plot_view(p, now, raining) for p in plots]}


def _result(plot: FarmPlot, now: datetime, message: str, **extra: Any) -> dict[str, Any]:
    raining = WeatherTimeline(get_game_data().environment).weather_at(now) == "rain"
    return {"message": message, "plot": plot_view(plot, now, raining), **extra}


def till(db: Session, user: User, x: float, y: float, tx: int, ty: int) -> dict[str, Any]:
    ctx = begin_action(db, user, x, y, cooldown="farm_action", map_id=HOME_MAP)
    _require_reach(ctx.character, tx, ty)
    plot = _plot(db, ctx.character.id, tx, ty, lock=True)
    if plot is None or plot.state == "withered":
        spend(db, ctx.character, "till", "farm_action")
    if plot is None:
        plot = FarmPlot(character_id=ctx.character.id, tile_x=tx, tile_y=ty, state="tilled", growth_minutes=0)
        db.add(plot)
        message = "Đã cuốc đất xong, sẵn sàng gieo hạt!"
    elif plot.state == "withered":
        plot.state, plot.crop_id, plot.planted_at, plot.withered_at = "tilled", None, None, None
        plot.growth_minutes, plot.growth_updated_at = 0, None
        message = "Đã dọn cây héo và cuốc lại đất."
    elif plot.state == "tilled":
        raise GameError("ALREADY_TILLED", "Ô đất này đã được cuốc rồi.", 409)
    else:
        raise GameError("PLOT_BUSY", "Ô đất đang có cây, không cuốc được.", 409)
    db.commit()
    return _result(plot, ctx.now, message)


def plant(db: Session, user: User, x: float, y: float, tx: int, ty: int, crop_id: str) -> dict[str, Any]:
    data = get_game_data()
    crop = data.crops.crop_by_id().get(crop_id)
    if crop is None:
        raise GameError("UNKNOWN_CROP", "Loại hạt giống không tồn tại.", 422)
    ctx = begin_action(db, user, x, y, cooldown="farm_action", map_id=HOME_MAP)
    character = ctx.character
    _require_reach(character, tx, ty)
    plot = _plot(db, character.id, tx, ty, lock=True)
    if plot is None:
        raise GameError("NOT_TILLED", "Hãy cuốc đất trước khi gieo hạt.", 409)
    if plot.state != "tilled":
        raise GameError("PLOT_BUSY", "Ô đất này đang có cây rồi.", 409)
    farming_level = get_skills(db, character.id)["farming"].level
    if farming_level < crop.min_farming_level:
        raise GameError("SKILL_TOO_LOW", f"Cần kỹ năng Làm nông cấp {crop.min_farming_level} để trồng {crop.name}.", 409)
    spend(db, character, "plant", "farm_action")
    remaining = remove_item(db, character.id, f"seed_{crop.id}", 1)

    now = ctx.now
    plot.state = "planted"
    plot.crop_id = crop.id
    plot.planted_at = now
    plot.growth_minutes = 0
    plot.growth_updated_at = now
    plot.withered_at = None
    # Đất đã tưới trước khi gieo vẫn giữ ẩm; nếu khô thì tính khô từ lúc gieo
    plot.wet_until = max(plot.wet_until or now, now)
    notices = record(db, character.id, "crop_planted", 1, tags={"crop": crop.id})
    db.commit()
    return _result(plot, now, f"Đã gieo {crop.name}!",
                   inventory=[{"item_code": f"seed_{crop.id}", "quantity": remaining}], notifications=notices)


def water(db: Session, user: User, x: float, y: float, tx: int, ty: int) -> dict[str, Any]:
    data = get_game_data()
    ctx = begin_action(db, user, x, y, cooldown="farm_action", map_id=HOME_MAP)
    _require_reach(ctx.character, tx, ty)
    plot = _plot(db, ctx.character.id, tx, ty, lock=True)
    if plot is None:
        raise GameError("NOT_TILLED", "Hãy cuốc đất trước đã.", 409)
    now = ctx.now
    _settle_plot(plot, now, WeatherTimeline(data.environment))
    if plot.state == "withered":
        db.commit()
        raise GameError("WITHERED", "Cây đã héo mất rồi, hãy cuốc lại đất nhé.", 409)
    spend(db, ctx.character, "water", "farm_action")
    plot.last_watered_at = now
    plot.wet_until = now + timedelta(minutes=data.crops.config.wet_duration_minutes)
    db.commit()
    return _result(plot, now, "Tưới nước mát rượi!")


def harvest(db: Session, user: User, x: float, y: float, tx: int, ty: int) -> dict[str, Any]:
    data = get_game_data()
    ctx = begin_action(db, user, x, y, cooldown="farm_action", map_id=HOME_MAP)
    character = ctx.character
    _require_reach(character, tx, ty)
    plot = _plot(db, character.id, tx, ty, lock=True)
    if plot is None or plot.state != "planted" or plot.crop_id is None:
        raise GameError("NOTHING_TO_HARVEST", "Ô đất này chưa có gì để thu hoạch.", 409)
    now = ctx.now
    _settle_plot(plot, now, WeatherTimeline(data.environment))
    crop = data.crops.crop_by_id()[plot.crop_id]
    if plot.state != "planted" or plot.growth_minutes < crop.grow_minutes:
        db.commit()
        raise GameError("NOT_READY", f"{crop.name} chưa chín đâu, chờ thêm chút nhé.", 409)

    spend(db, character, "harvest", "farm_action")
    amount = rng.randint(*crop.yield_)
    quantity = add_item(db, character.id, f"crop_{crop.id}", amount)
    skill = add_skill_exp(db, character.id, "farming", crop.exp)
    char_gain = add_character_exp(character, max(1, math.ceil(crop.exp / 2)))
    plot.state, plot.crop_id, plot.planted_at = "tilled", None, None
    plot.growth_minutes, plot.growth_updated_at = 0, None
    notices = record(db, character.id, "crop_harvested", amount, tags={"crop": crop.id})
    db.commit()
    return _result(
        plot, now, f"Thu hoạch được {amount} {crop.name}!",
        notifications=notices,
        harvested={"crop_id": crop.id, "name": crop.name, "amount": amount, "color": crop.produce},
        inventory=[{"item_code": f"crop_{crop.id}", "quantity": quantity}],
        skill={"code": "farming", **skill.__dict__},
        character_level_up=char_gain.leveled_up,
    )
