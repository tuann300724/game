"""Khuôn kiểm tra số liệu sức khỏe: stamina_costs, vitals, climate, illnesses, medicines (.json)."""
from __future__ import annotations

from typing import Literal, get_args

from pydantic import BaseModel, Field, model_validator

Season = Literal["spring", "summer", "autumn", "winter"]
Weather = Literal["sunny", "rain", "snow", "cold_wind"]
WorkAction = Literal["fish", "chop", "mine", "till", "plant", "water", "harvest"]
Rest = Literal["idle", "sit", "sleep"]


def _need(name: str, have, kind) -> None:
    missing = set(get_args(kind)) - set(have)
    if missing:
        raise ValueError(f"{name}: thiếu {sorted(missing)}")


# ---------- stamina_costs.json ----------
class ActionCost(BaseModel):
    name: str
    cost: float = Field(ge=0, le=100)
    skill: str | None = None  # kỹ năng giúp đỡ tốn thể lực và làm nhanh hơn (skills.json)
    cooldown: str | None = None  # tên thời gian chờ trong actions.json → cooldowns_seconds


class StaminaCosts(BaseModel):
    actions: dict[WorkAction, ActionCost]
    move_per_minute: float = Field(ge=0)

    @model_validator(mode="after")
    def _all(self) -> "StaminaCosts":
        _need("actions", self.actions, WorkAction)
        return self


# ---------- vitals.json ----------
class RestRates(BaseModel):
    idle: float = Field(ge=0)
    sit: float = Field(ge=0)
    sleep: float = Field(ge=0)


class StaminaRules(BaseModel):
    regen_per_minute: RestRates
    low_below: float
    exhausted_below: float = Field(gt=0)
    low_speed_mult: float = Field(gt=0, le=1)
    exhausted_speed_mult: float = Field(gt=0, le=1)
    low_action_mult: float = Field(ge=1)


class HealthRules(BaseModel):
    regen_per_minute: RestRates


class OfflineRules(BaseModel):
    max_illness_minutes: float = Field(ge=0)
    min_health: float = Field(ge=1, le=100)
    comfort_after_minutes: float = Field(gt=0)


class FaintRules(BaseModel):
    fee: int = Field(ge=0)
    health: float = Field(gt=0, le=100)
    stamina: float = Field(ge=0, le=100)
    max_illness_severity: float = Field(gt=0, le=100)


class RelaxedRules(BaseModel):
    stamina_cost_mult: float = Field(ge=0, le=1)
    illness_chance_mult: float = Field(ge=0, le=1)
    worsen_mult: float = Field(ge=0, le=1)
    health_loss_mult: float = Field(ge=0, le=1)
    slow_effects: bool
    block_actions: bool
    faint_fee: int = Field(ge=0)


WarningId = Literal["cold", "hot", "wet", "incubating", "sick", "tired", "seasick"]


class FoodRules(BaseModel):
    """Thể lực hồi khi ăn nông sản = base + giá bán × per_price, tối đa max."""

    base: float = Field(ge=0)
    per_price: float = Field(ge=0)
    max: float = Field(ge=0)


class VitalsConfig(BaseModel):
    tick_seconds: float = Field(gt=0)
    step_seconds: float = Field(gt=0)
    online_gap_seconds: float = Field(gt=0)
    stamina: StaminaRules
    health: HealthRules
    work_heat_seconds: float = Field(ge=0)
    moving_px_per_second: float = Field(gt=0)
    shelter_reach_px: float = Field(ge=0)
    # Đang nghỉ mà đi quá quãng này thì coi như đã đứng dậy
    rest_break_px: float = Field(gt=0)
    food: FoodRules
    offline: OfflineRules
    faint: FaintRules
    relaxed: RelaxedRules
    warnings: dict[WarningId, str]

    @model_validator(mode="after")
    def _check(self) -> "VitalsConfig":
        if self.online_gap_seconds < self.tick_seconds * 2:
            raise ValueError("online_gap_seconds phải lớn hơn ít nhất 2 lần tick_seconds")
        _need("warnings", self.warnings, WarningId)
        return self


# ---------- climate.json ----------
class BodyRules(BaseModel):
    normal: float
    min: float
    max: float
    cold_below: float
    hot_above: float
    comfort_low: float
    comfort_high: float
    cold_gain: float = Field(gt=0)
    hot_gain: float = Field(gt=0)
    insulation_heat_ratio: float = Field(ge=0)
    tau_minutes: float = Field(gt=0)
    warm_up_tau_minutes: float = Field(gt=0)
    still_in_cold_rate: float = Field(ge=1)
    wet_cooling_rate: float = Field(ge=0)
    wet_chill_degrees: float = Field(ge=0)
    heat_move: float = Field(ge=0)
    heat_work: float = Field(ge=0)
    hot_stamina_mult: float = Field(ge=1)


class DryRates(BaseModel):
    outdoor: float = Field(ge=0)
    sunny: float = Field(ge=0)
    shelter: float = Field(ge=0)
    indoor: float = Field(ge=0)


class WetnessRules(BaseModel):
    gain_per_minute: dict[Weather, float]
    dry_per_minute: DryRates
    warn_above: float


class ClimateConfig(BaseModel):
    season_temp: dict[Season, float]
    # Các mốc [giờ, chênh lệch độ], nội suy thẳng giữa hai mốc
    hour_offsets: list[tuple[float, float]] = Field(min_length=2)
    weather_offset: dict[Weather, float]
    zone_offset: dict[str, float]
    indoor_temp: float
    body: BodyRules
    wetness: WetnessRules

    @model_validator(mode="after")
    def _check(self) -> "ClimateConfig":
        hours = [h for h, _ in self.hour_offsets]
        if hours[0] != 0 or hours[-1] != 24 or any(a >= b for a, b in zip(hours, hours[1:])):
            raise ValueError("hour_offsets phải tăng dần từ 0 tới 24 giờ")
        _need("season_temp", self.season_temp, Season)
        _need("weather_offset", self.weather_offset, Weather)
        return self


# ---------- illnesses.json ----------
class InfectionRules(BaseModel):
    base_chance_per_minute: float = Field(ge=0, le=1)
    cold_weight: float = Field(ge=0)
    cold_full_minutes: float = Field(gt=0)
    wet_weight: float = Field(ge=0)
    wet_above: float
    tired_weight: float = Field(ge=0)
    tired_below: float = Field(gt=0)
    immune_minutes: float = Field(ge=0)
    start_severity: float = Field(gt=0, le=100)
    kinds: dict[str, float] = Field(min_length=1)


class Complication(BaseModel):
    to: str
    min_severity: float
    untreated_minutes: float


class IllnessStage(BaseModel):
    id: str
    name: str
    from_: float = Field(alias="from", ge=0, le=100)
    stamina_mult: float = Field(ge=1)
    speed_mult: float = Field(gt=0, le=1)
    health_loss_per_minute: float = Field(ge=0)
    blocks: list[WorkAction]


class IllnessDef(BaseModel):
    id: str
    name: str
    emotion: Literal["cough", "fever"]
    incubation_minutes: float = Field(ge=0)
    temp_offset: float
    symptoms: str
    complication: Complication | None
    stages: list[IllnessStage] = Field(min_length=1)

    def stage(self, severity: float) -> IllnessStage:
        return [s for s in self.stages if severity >= s.from_][-1]


class Comfort(BaseModel):
    """Đồ ấm, tắm nóng, phòng khách sạn: ấm người, đỡ bệnh, khô người."""

    warmth: float = Field(default=0, ge=0)
    relief: float = Field(default=0, ge=0)
    dry: float = Field(default=0, ge=0)


class DriftRates(BaseModel):
    """Mức bệnh thay đổi mỗi phút (dương = nặng lên)."""

    exposed: float
    normal: float
    warm: float
    sit: float
    sleep: float


class IllnessConfig(BaseModel):
    infection: InfectionRules
    # Trong lúc ủ bệnh, chỗ ấm/nghỉ ngơi có tác dụng nhanh gấp bấy nhiêu lần
    incubation_recover_mult: float = Field(ge=0)
    drift_per_minute: DriftRates
    illnesses: list[IllnessDef] = Field(min_length=1)
    comforts: dict[str, Comfort]

    @model_validator(mode="after")
    def _check(self) -> "IllnessConfig":
        targets = set(self.infection.kinds) | {i.complication.to for i in self.illnesses if i.complication}
        unknown = targets - {i.id for i in self.illnesses}
        if unknown:
            raise ValueError(f"Bệnh chưa định nghĩa: {sorted(unknown)}")
        for ill in self.illnesses:
            froms = [s.from_ for s in ill.stages]
            if froms[0] != 0 or froms != sorted(froms):
                raise ValueError(f"{ill.id}: các giai đoạn phải tăng dần từ 0")
        return self

    def get(self, illness_id: str) -> IllnessDef:
        return next(i for i in self.illnesses if i.id == illness_id)


# ---------- medicines.json ----------
class MedicineBuff(BaseModel):
    minutes: float = Field(gt=0)
    illness_chance_mult: float = Field(default=1, ge=0, le=1)
    insulation: float = 0
    seasick_mult: float = Field(default=1, ge=0, le=1)


class MedicineDef(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]+$")
    name: str
    price: int = Field(gt=0)
    color: str
    shape: Literal["bottle", "pills", "mask", "patch", "cup"]
    desc: str
    treats: dict[str, float]
    always_usable: bool = False
    stamina: float = Field(default=0, ge=0)
    warmth: float = Field(default=0, ge=0)
    buff: MedicineBuff | None = None
    settles_seasick: float = Field(default=0, ge=0, le=100)  # bớt ngay bấy nhiêu điểm say sóng
    interval_minutes: float = Field(ge=0)
    max_per_day: int = Field(ge=1)


class MedicinesConfig(BaseModel):
    exam_fee: int = Field(ge=0)
    medicines: list[MedicineDef] = Field(min_length=1)

    def get(self, medicine_id: str) -> MedicineDef | None:
        return next((m for m in self.medicines if m.id == medicine_id), None)
