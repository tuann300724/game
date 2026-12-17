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
from app.services import character_service, clock, garden_service
from app.services.environment import WeatherTimeline
from app.services.errors import GameError
from app.services.game_data import HOME_MAP, CropDef, FarmingRules, get_game_data
from app.services.interaction import begin_action, distance_to_rect
from app.services.inventory_service import add_item, remove_item
from app.services.progress_service import record
from app.services.progression import get_skills, reward_work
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
    boost_until: datetime | None = None  # vòi phun
    boost_mult: float = 1
    ripe_minutes: float = 0  # đã chín bao lâu: trái to dần theo số này


def _minutes(a: datetime, b: datetime) -> float:
    return max(0.0, (b - a).total_seconds() / 60)


def settle_growth(g: GrowthState, crop: CropDef, rules: FarmingRules, now: datetime, timeline: Timeline) -> GrowthState:
    """Tính phát triển của cây từ g.growth_updated_at tới now. Trả về chính g đã cập nhật."""
    if g.state != "planted" or now <= g.growth_updated_at:
        return g
    target = crop.grow_minutes
    wet_span = timedelta(minutes=rules.wet_duration_minutes)
    wither_span = timedelta(minutes=rules.wither_after_minutes)
    t = ripe_at = g.growth_updated_at

    def advance(until: datetime, speed: float) -> None:
        """Lớn từ t tới until; chín giữa chừng thì nhớ lại đúng lúc đó."""
        nonlocal ripe_at
        left, minutes = target - g.growth_minutes, _minutes(t, until)
        if speed > 0 and left <= minutes * speed:
            g.growth_minutes, ripe_at = target, t + timedelta(minutes=left / speed)
        else:
            g.growth_minutes += minutes * speed

    while t < now and g.growth_minutes < target:
        seg_end = min(now, timeline.next_change(t))
        # Mưa, nắng gắt và vòi phun làm cây lớn nhanh hơn; đất khô thì không được hưởng
        speed = garden_service.weather_speed(timeline, t)
        if g.boost_until and g.boost_until > t:
            seg_end, speed = min(seg_end, g.boost_until), speed * g.boost_mult
        if timeline.weather_at(t) == "rain":
            # Mưa: đất ẩm suốt đoạn này và còn ẩm thêm sau khi tạnh
            advance(seg_end, speed)
            g.wet_until = max(g.wet_until, seg_end + wet_span)
            t = seg_end
            continue

        if g.wet_until > t:
            wet_end = min(seg_end, g.wet_until)
            advance(wet_end, speed)
            t = wet_end
            if g.growth_minutes >= target or t >= seg_end:
                continue

        # Đoạn đất khô [t, seg_end): đếm thời gian khô liên tục từ lúc hết ẩm
        wither_at = g.wet_until + wither_span
        dry_end = min(seg_end, wither_at)
        if dry_end > t:
            advance(dry_end, rules.dry_growth_rate)
        if g.growth_minutes >= target:
            break
        if wither_at <= seg_end:
            g.state = "withered"
            g.withered_at = max(wither_at, t)
            break
        t = seg_end

    if g.growth_minutes >= target:
        g.ripe_minutes += _minutes(ripe_at, now)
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
        boost_until=plot.boost_until,
        boost_mult=plot.boost_mult,
        ripe_minutes=plot.ripe_minutes,
    )
    settle_growth(g, crop, get_game_data().crops.config, now, timeline)
    plot.state = g.state
    plot.growth_minutes = g.growth_minutes
    plot.growth_updated_at = g.growth_updated_at
    plot.wet_until = g.wet_until
    plot.withered_at = g.withered_at
    plot.ripe_minutes = g.ripe_minutes
    if plot.state == "planted":
        garden_service.apply_weather(plot, now, timeline)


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
            minutes_left=0 if ready else round((crop.grow_minutes - plot.growth_minutes) / _speed_now(plot, now), 1),
            harvests_left=crop.harvests - plot.harvests,
            boosted=bool(plot.boost_until and plot.boost_until > now),
            lucky=bool(plot.luck_until and plot.luck_until > now),
            weather_mut=plot.weather_mut,
        )
        if ready:
            view.update(garden_service.size_view(plot, crop))
        if garden_service.color_shown(plot, crop.grow_minutes):
            view["color"] = plot.color
    return view


def _speed_now(plot: FarmPlot, now: datetime) -> float:
    """Tốc độ lớn lúc này, để báo còn bao lâu nữa thì chín."""
    speed = garden_service.weather_speed(WeatherTimeline(get_game_data().environment), now)
    return speed * (plot.boost_mult if plot.boost_until and plot.boost_until > now else 1)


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
    garden_service.require_open(character, tx, ty)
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
    return {"plots": [plot_view(p, now, raining) for p in plots], "beds": character.garden_beds,
            "devices": garden_service.devices_view(db, character.id, now)}


def _result(plot: FarmPlot, now: datetime, message: str, **extra: Any) -> dict[str, Any]:
    raining = WeatherTimeline(get_game_data().environment).weather_at(now) == "rain"
    return {"message": message, "plot": plot_view(plot, now, raining), **extra}


def till(db: Session, user: User, x: float, y: float, tx: int, ty: int) -> dict[str, Any]:
    ctx = begin_action(db, user, x, y, cooldown="farm_action", map_id=HOME_MAP)
    _require_reach(ctx.character, tx, ty)
    plot = _plot(db, ctx.character.id, tx, ty, lock=True)
    if plot is None or plot.state == "withered":
        spend(db, ctx.character, "till")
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
        raise GameError("SKILL_TOO_LOW", f"Cần Trồng cây & hoa cấp {crop.min_farming_level} để trồng {crop.name}.", 409)
    spend(db, character, "plant")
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
    plot.harvests = 0
    garden_service.new_plant(plot, now)
    garden_service.cover_new_plant(db, plot, now)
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
    spend(db, ctx.character, "water")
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

    spend(db, character, "harvest")
    amount = rng.randint(*crop.yield_)
    code = garden_service.crop_code(plot)
    item, mutated = data.items[code], bool(plot.color or plot.weather_mut)
    quantity = add_item(db, character.id, code, amount)
    gains = reward_work(db, character, "farming", crop.exp)
    harvested = {"crop_id": crop.id, "name": item.name, "amount": amount, "color": crop.produce,
                 "mutations": [m for m in (plot.color, plot.weather_mut) if m], "value": item.sell_price * amount,
                 "size": garden_service.size_view(plot, crop)["size"]}
    plot.harvests += 1
    if plot.harvests < crop.harvests:  # cây còn cho quả: lùi lại một đoạn rồi lớn tiếp
        plot.growth_minutes, plot.growth_updated_at = crop.grow_minutes - crop.regrow_minutes, now
        plot.wet_until = max(plot.wet_until or now, now)  # tính khô lại từ lúc hái
        garden_service.new_plant(plot, now)
    else:
        plot.state, plot.crop_id, plot.planted_at = "tilled", None, None
        plot.growth_minutes, plot.growth_updated_at, plot.color, plot.weather_mut = 0, None, None, None
    notices = record(db, character.id, "mutation_harvested", 1) if mutated else []
    notices += record(db, character.id, "crop_harvested", amount, tags={"crop": crop.id})
    db.commit()
    return _result(
        plot, now, f"Thu hoạch được {amount} {item.name}!",
        notifications=notices,
        harvested=harvested,
        inventory=[{"item_code": code, "quantity": quantity}],
        **gains,
    )
