"""Mô phỏng sức khỏe (hàm thuần, không đụng DB): thể lực, sức khỏe, thân nhiệt, độ ướt, bệnh.

advance() chia một quãng thời gian thành các bước ngắn. Phần vượt quá online_gap_seconds được coi là offline:
nhân vật tự về chỗ ấm và khô, bệnh chỉ tiến triển tối đa offline.max_illness_minutes, không nhiễm bệnh mới, không ngất.
"""
from __future__ import annotations

import math
import random
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from app.services.game_data import GameData
from app.services.vitals_config import ClimateConfig, IllnessStage


@dataclass(frozen=True)
class Gear:
    """Tổng chỉ số trang phục: giữ ấm (độ), chống nước (%), độ thoáng (độ)."""

    insulation: float = 0
    waterproof: float = 0
    breathability: float = 0


@dataclass(frozen=True)
class Air:
    """Mùa, giờ và thời tiết tại một thời điểm."""

    season: str
    hour: float
    weather: str
    temp: float = 0  # chênh lệch nhiệt độ của kiểu thời tiết (nắng gắt, bão tuyết...)
    wet: float = 1  # hệ số bị ướt (mưa phùn ướt chậm, giông bão ướt nhanh)


@dataclass(frozen=True)
class Exposure:
    """Nhân vật đang ở đâu, làm gì. place: outdoor | shelter (hiên nhà) | indoor.

    soak: độ ướt tăng mỗi phút vì lội nước hoặc sóng tạt; sway: điểm say sóng mỗi phút khi đi thuyền.
    """

    place: str = "outdoor"
    zone: str | None = None
    moving: bool = False
    working: bool = False
    soak: float = 0
    sway: float = 0


@dataclass
class Illness:
    kind: str
    severity: float
    minutes: float = 0
    untreated: float = 0


@dataclass
class State:
    stamina: float = 100
    health: float = 100
    body_temp: float = 37
    wetness: float = 0
    cold_minutes: float = 0
    resting: str = "idle"
    relaxed: bool = False
    illnesses: list[Illness] = field(default_factory=list)
    immune_until: datetime | None = None
    illness_chance_mult: float = 1
    fainted: bool = False
    heavy: bool = False  # túi đồ đã tới mức nặng (items.json → load)
    walk_less: float = 0  # cấp Tổng bớt thể lực khi đi bộ (0..1)
    seasick: float = 0  # 0..100, từ sea.json → seasick.sick_above trở lên là say sóng
    seasick_mult: float = 1


def clamp(v: float, lo: float = 0, hi: float = 100) -> float:
    return max(lo, min(hi, v))


def ambient_temp(cfg: ClimateConfig, air: Air, exp: Exposure) -> float:
    """Nhiệt độ môi trường = mùa + giờ trong ngày + thời tiết + khu vực; trong nhà thì ấm cố định."""
    if exp.place == "indoor":
        return cfg.indoor_temp
    pts = cfg.hour_offsets
    (h0, v0), (h1, v1) = next((a, b) for a, b in zip(pts, pts[1:]) if a[0] <= air.hour <= b[0])
    hour = v0 + (v1 - v0) * (air.hour - h0) / (h1 - h0)
    return cfg.season_temp[air.season] + hour + cfg.weather_offset[air.weather] + air.temp + cfg.zone_offset.get(exp.zone or "", 0)


def target_body_temp(cfg: ClimateConfig, ambient: float, gear: Gear, exp: Exposure, wetness: float) -> float:
    """Thân nhiệt sẽ tiến dần về đây nếu cứ ở mãi trong điều kiện này."""
    b = cfg.body
    feels = ambient - b.wet_chill_degrees * wetness / 100
    feels += b.heat_work if exp.working else b.heat_move if exp.moving else 0
    low = b.comfort_low - gear.insulation
    high = b.comfort_high + gear.breathability - gear.insulation * b.insulation_heat_ratio
    if feels < low:
        return max(b.min, b.normal - (low - feels) * b.cold_gain)
    if feels > high:
        return min(b.max, b.normal + (feels - high) * b.hot_gain)
    return b.normal


def symptomatic(data: GameData, ill: Illness) -> bool:
    return ill.minutes >= data.illnesses.get(ill.kind).incubation_minutes


def active_stages(data: GameData, s: State) -> list[IllnessStage]:
    return [data.illnesses.get(i.kind).stage(i.severity) for i in s.illnesses if symptomatic(data, i)]


def shown_temp(data: GameData, s: State) -> float:
    """Thân nhiệt hiển thị: môi trường + sốt (sốt càng nặng càng nóng)."""
    b = data.climate.body
    fever = max((data.illnesses.get(i.kind).temp_offset * i.severity / 100
                 for i in s.illnesses if symptomatic(data, i)), default=0)
    return clamp(s.body_temp + fever, b.min, b.max)


def stamina_mult(data: GameData, s: State) -> float:
    mult = max((st.stamina_mult for st in active_stages(data, s)), default=1.0)
    if s.body_temp > data.climate.body.hot_above:
        mult *= data.climate.body.hot_stamina_mult
    if s.heavy:
        mult *= data.carry.load.stamina_mult
    return mult * (data.vitals.relaxed.stamina_cost_mult if s.relaxed else 1)


def speed_mult(data: GameData, s: State) -> float:
    if s.relaxed and not data.vitals.relaxed.slow_effects:
        return 1.0
    r = data.vitals.stamina
    tired = r.exhausted_speed_mult if s.stamina < r.exhausted_below else r.low_speed_mult if s.stamina < r.low_below else 1.0
    return min(tired, *(st.speed_mult for st in active_stages(data, s)), 1.0) * (data.carry.load.speed_mult if s.heavy else 1)


def stamina_relief(data: GameData, s: State) -> float:
    return data.vitals.relaxed.stamina_cost_mult if s.relaxed else 1


def action_mult(data: GameData, s: State) -> float:
    """Hệ số kéo dài thời gian mỗi hành động."""
    if s.relaxed and not data.vitals.relaxed.slow_effects:
        return 1.0
    return data.vitals.stamina.low_action_mult if s.stamina < data.vitals.stamina.low_below else 1.0


def infection_chance(data: GameData, s: State) -> float:
    """Xác suất nhiễm bệnh mỗi phút: do lạnh kéo dài và ướt; kiệt sức làm dễ ốm thêm."""
    r = data.illnesses.infection
    risk = r.cold_weight * min(1.0, s.cold_minutes / r.cold_full_minutes)
    if s.wetness >= r.wet_above:
        risk += r.wet_weight * s.wetness / 100
    if risk <= 0:  # chỉ mệt thôi thì không ốm
        return 0.0
    if s.stamina < r.tired_below:
        risk += r.tired_weight * (1 - s.stamina / r.tired_below)
    mult = s.illness_chance_mult * (data.vitals.relaxed.illness_chance_mult if s.relaxed else 1)
    return min(1.0, r.base_chance_per_minute * risk * mult)


def relieve(data: GameData, s: State, ill: Illness, amount: float, now: datetime) -> bool:
    """Giảm mức bệnh. Trả True nếu khỏi hẳn (kèm thời gian miễn nhiễm)."""
    ill.severity -= amount
    ill.untreated = 0
    if ill.severity > 0:
        return False
    s.illnesses.remove(ill)
    s.immune_until = now + timedelta(minutes=data.illnesses.infection.immune_minutes)
    return True


def _progress_illnesses(data: GameData, s: State, now: datetime, minutes: float, drift: float, can_complicate: bool) -> None:
    cfg = data.illnesses
    if drift > 0 and s.relaxed:
        drift *= data.vitals.relaxed.worsen_mult
    for ill in list(s.illnesses):
        incubating = not symptomatic(data, ill)
        ill.minutes += minutes
        if incubating:
            # Đang ủ bệnh: vào chỗ ấm, nghỉ ngơi sớm là thoát
            if drift < 0:
                relieve(data, s, ill, -drift * cfg.incubation_recover_mult * minutes, now)
            continue
        if drift <= 0:
            ill.severity += drift * minutes
            if ill.severity <= 0:
                relieve(data, s, ill, 0, now)
            continue
        ill.severity = min(100.0, ill.severity + drift * minutes)
        ill.untreated += minutes
        comp = cfg.get(ill.kind).complication
        if can_complicate and comp and ill.severity >= comp.min_severity and ill.untreated >= comp.untreated_minutes:
            # Biến chứng thay thế bệnh cũ, không ủ bệnh lại
            s.illnesses.remove(ill)
            if all(o.kind != comp.to for o in s.illnesses):
                s.illnesses.append(Illness(comp.to, cfg.infection.start_severity, cfg.get(comp.to).incubation_minutes))


def _health(data: GameData, s: State, minutes: float) -> None:
    loss = sum(st.health_loss_per_minute for st in active_stages(data, s))
    if s.relaxed:
        loss *= data.vitals.relaxed.health_loss_mult
    if loss > 0 and s.resting != "sleep":
        s.health = clamp(s.health - loss * minutes)
    else:
        s.health = clamp(s.health + getattr(data.vitals.health.regen_per_minute, s.resting) * minutes)


def _step(data: GameData, s: State, gear: Gear, exp: Exposure, air: Air, now: datetime, dt: float, rng: random.Random) -> None:
    """Một bước dt phút khi đang online."""
    climate, infection = data.climate, data.illnesses.infection
    body, wet = climate.body, climate.wetness
    if exp.moving:
        s.resting = "idle"

    # Độ ướt: mưa/tuyết làm ướt, còn lại thì khô dần
    gain = wet.gain_per_minute.get(air.weather, 0) if exp.place == "outdoor" else 0
    gain = gain * air.wet + exp.soak
    if gain:
        change = gain * (1 - gear.waterproof / 100)
    else:
        change = -getattr(wet.dry_per_minute, "sunny" if exp.place == "outdoor" and air.weather == "sunny" else exp.place)
    s.wetness = clamp(s.wetness + change * dt)

    # Thân nhiệt
    target = target_body_temp(climate, ambient_temp(climate, air, exp), gear, exp, s.wetness)
    recovering = abs(target - body.normal) < abs(s.body_temp - body.normal)
    rate = 1 / (body.warm_up_tau_minutes if recovering else body.tau_minutes)
    if target < min(s.body_temp, body.normal):
        rate *= 1 + body.wet_cooling_rate * s.wetness / 100
        if exp.place == "outdoor" and not exp.moving and not exp.working:
            rate *= body.still_in_cold_rate
    s.body_temp = clamp(s.body_temp + (target - s.body_temp) * (1 - math.exp(-rate * dt)), body.min, body.max)
    chilled = s.body_temp < body.cold_below
    s.cold_minutes = clamp(s.cold_minutes + (dt if chilled else -2 * dt), 0, 60)

    # Thể lực
    if exp.moving:
        s.stamina = clamp(s.stamina - data.stamina_costs.move_per_minute * stamina_mult(data, s) * (1 - s.walk_less) * dt)
    else:
        s.stamina = clamp(s.stamina + getattr(data.vitals.stamina.regen_per_minute, s.resting) * dt)

    # Say sóng: lắc lư thì tăng, lên bờ là hết dần; đang say thì mất thêm thể lực
    rules = data.sea.seasick
    s.seasick = clamp(s.seasick + (exp.sway * s.seasick_mult if exp.sway else -rules.recover_per_minute) * dt)
    if s.seasick >= rules.sick_above:
        s.stamina = clamp(s.stamina - rules.stamina_per_minute * stamina_relief(data, s) * dt)

    # Bệnh
    drifts = data.illnesses.drift_per_minute
    if s.resting == "sleep":
        drift = drifts.sleep
    elif chilled or s.wetness >= infection.wet_above:
        drift = drifts.exposed
    elif s.resting == "sit":
        drift = drifts.sit
    else:
        drift = drifts.warm if exp.place == "indoor" else drifts.normal
    healthy = not s.illnesses
    _progress_illnesses(data, s, now, dt, drift, can_complicate=True)
    if healthy and (s.immune_until is None or s.immune_until <= now):
        chance = infection_chance(data, s)
        if chance > 0 and rng.random() < 1 - (1 - chance) ** dt:
            kinds = infection.kinds
            kind = rng.choices(list(kinds), weights=list(kinds.values()))[0]
            s.illnesses.append(Illness(kind, infection.start_severity))

    _health(data, s, dt)
    if s.health <= 0:
        s.fainted = True


def _offline(data: GameData, s: State, now: datetime, minutes: float) -> None:
    rules = data.vitals.offline
    s.resting = "idle"
    s.stamina = clamp(s.stamina + data.vitals.stamina.regen_per_minute.idle * minutes)
    ease = min(1.0, minutes / rules.comfort_after_minutes)
    s.wetness *= 1 - ease
    s.seasick *= 1 - ease
    s.cold_minutes *= 1 - ease
    s.body_temp += (data.climate.body.normal - s.body_temp) * ease
    ill_minutes = min(minutes, rules.max_illness_minutes)
    floor = min(s.health, rules.min_health)
    _health(data, s, ill_minutes if active_stages(data, s) else minutes)
    s.health = max(s.health, floor)
    _progress_illnesses(data, s, now, ill_minutes, data.illnesses.drift_per_minute.normal, can_complicate=False)


def advance(data: GameData, s: State, gear: Gear, exp: Exposure, air_at: Callable[[datetime], Air],
            start: datetime, end: datetime, rng: random.Random) -> State:
    """Đưa trạng thái từ start tới end. Dừng ngay khi ngất."""
    total = max(0.0, (end - start).total_seconds())
    online = min(total, data.vitals.online_gap_seconds)
    done = 0.0
    while done < online and not s.fainted:
        dt = min(data.vitals.step_seconds, online - done)
        t = start + timedelta(seconds=done)
        _step(data, s, gear, exp, air_at(t), t, dt / 60, rng)
        done += dt
    if total > online and not s.fainted:
        _offline(data, s, end, (total - online) / 60)
    return s
