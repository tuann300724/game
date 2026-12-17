"""Nạp và kiểm tra số liệu cân bằng game từ thư mục data/.

Mọi file JSON được validate bằng Pydantic ngay khi khởi động: nếu số liệu sai,
server dừng với thông báo rõ ràng thay vì lỗi ngầm khi đang chơi.
"""
from __future__ import annotations

import hashlib
import heapq
import json
import math
import threading
from datetime import datetime
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field, PrivateAttr, ValidationError, field_validator, model_validator

from app.config import get_settings
from app.services.angling_config import (
    ContestConfig,
    DifficultyRules,
    FishArea,
    FreshnessRules,
    PityRules,
    RodCraft,
    TackleDef,
    TensionRules,
    TreasureDef,
    Water,
)
from app.services.garden_config import GEAR, SEP, GardenConfig, base_code
from app.services.sea_config import SeaConfig, ZonesConfig
from app.services.vitals_config import (
    ClimateConfig,
    IllnessConfig,
    MedicinesConfig,
    Season,
    StaminaCosts,
    VitalsConfig,
    Weather,
)


class GameDataError(RuntimeError):
    """Lỗi khi số liệu trong data/ không hợp lệ."""


# ---------- character.json ----------
class ColorOption(BaseModel):
    hex: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    name: str


class ChoiceOption(BaseModel):
    id: str = Field(min_length=1, max_length=16)
    name: str
    icon: str = ""
    # Chỉ số trang phục: giữ ấm (độ), chống nước (%), độ thoáng (độ)
    insulation: float = Field(default=0, ge=0, le=30)
    waterproof: float = Field(default=0, ge=0, le=100)
    breathability: float = Field(default=0, ge=0, le=15)
    # Tủ đồ: starter = ai cũng có sẵn (chỉ "none": không đội / không đeo gì), còn lại phải mua; one_piece = đồ một mảnh, chiếm cả chỗ áo và quần; seasons trống = mặc quanh năm
    starter: bool = False
    one_piece: bool = False
    seasons: list[Season] = Field(default_factory=list)
    gender: Literal["unisex", "female", "male"] = "unisex"  # dành cho ai lúc tạo nhân vật và trong tủ đồ
    shop_only: bool = False  # đồ trong clothing.json: phải mua, không chọn được lúc tạo nhân vật

    def suits(self, gender: str) -> bool:
        """Nhân vật trung tính chọn được cả đồ nam lẫn đồ nữ."""
        return gender not in ("female", "male") or self.gender in ("unisex", gender)


class HairDye(BaseModel):
    """Màu tóc bán ở salon; mã trong tủ đồ = "hair_color:<id>"."""

    id: str = Field(pattern=r"^[a-z0-9_]{1,16}$")
    hex: str = Field(pattern=r"^#[0-9a-f]{6}$")
    name: str


DYE_PREFIX = "hair_color:"


# Các chỗ mặc đồ; mã món đồ = "<chỗ>:<id>", vd. "outfit:puffer"
WEAR_SLOTS = ("hair_style", "outfit", "bottom", "shoes", "headwear", "accessory")


class LookGroup(BaseModel):
    """Một nhóm lựa chọn ngoại hình (khuôn mặt, giày, phụ kiện...)."""
    name: str
    options: list[ChoiceOption] = Field(min_length=1)

    @property
    def id_set(self) -> set[str]:
        return {o.id for o in self.options}


class NameRules(BaseModel):
    min_length: int = Field(ge=1)
    max_length: int = Field(le=32)


class StartingStats(BaseModel):
    coins: int = Field(ge=0)
    level: int = Field(ge=1)
    exp: int = Field(ge=0)


class CharacterConfig(BaseModel):
    name_rules: NameRules
    starting_stats: StartingStats
    genders: list[ChoiceOption] = Field(min_length=1)
    body_types: list[ChoiceOption] = Field(min_length=1)
    hair_colors: list[HairDye] = Field(min_length=1)  # chọn được lúc tạo nhân vật
    hair_dyes: list[HairDye] = Field(default_factory=list)  # chỉ có ở salon
    shirt_colors: list[ColorOption] = Field(min_length=1)
    hair_styles: list[ChoiceOption] = Field(default_factory=lambda: [ChoiceOption(id="classic", name="Mặc định")])
    outfits: list[ChoiceOption] = Field(default_factory=lambda: [ChoiceOption(id="tee", name="Áo thun")])
    starting_items: dict[str, int] = Field(default_factory=dict)
    starting_rod_level: int = Field(default=1, ge=1)

    look_options: dict[str, LookGroup] = Field(default_factory=dict)
    # Đồ mặc sẵn theo giới tính khi người chơi chưa chọn (khớp LOOK_DEFAULTS trong pixelChibi.js)
    look_defaults: dict[str, dict[str, str]] = Field(default_factory=dict)
    max_outfit_presets: int = Field(default=6, ge=1, le=20)

    @model_validator(mode="after")
    def _check_wear(self) -> "CharacterConfig":
        for slot in WEAR_SLOTS:
            ids = [o.id for o in self.wear_options(slot)]
            if dup := {i for i in ids if ids.count(i) > 1}:
                raise ValueError(f"{slot}: trùng id {sorted(dup)} (character.json và clothing.json)")
        if any(len({getattr(d, key) for d in self.all_dyes}) < len(self.all_dyes) for key in ("id", "hex")):
            raise ValueError("hair_colors và hair_dyes không được trùng id hoặc màu")
        if self.outfits[0].one_piece:
            raise ValueError("outfits[0] là áo mặc thay khi cởi đồ một mảnh nên không được là one_piece")
        for gender, look in self.look_defaults.items():
            for slot, choice in look.items():
                option = self.wear_option(slot, choice)
                if option is None:
                    raise ValueError(f"look_defaults.{gender}.{slot}: không có món '{choice}'")
                if not option.suits(gender):
                    raise ValueError(f"look_defaults.{gender}.{slot}: '{choice}' là đồ của giới khác")
        return self

    @property
    def all_dyes(self) -> list[HairDye]:
        return self.hair_colors + self.hair_dyes

    def wear_options(self, slot: str) -> list[ChoiceOption]:
        if slot == "hair_style":
            return self.hair_styles
        if slot == "outfit":
            return self.outfits
        group = self.look_options.get(slot)
        return group.options if group and slot in WEAR_SLOTS else []

    def wear_option(self, slot: str, choice: str) -> ChoiceOption | None:
        return next((o for o in self.wear_options(slot) if o.id == choice), None)

    def is_one_piece(self, outfit: str) -> bool:
        option = self.wear_option("outfit", outfit)
        return option is not None and option.one_piece

    def worn(self, gender: str, hair_style: str, outfit: str, look: dict[str, str]) -> dict[str, str]:
        """Món đang mặc ở từng chỗ. Đồ một mảnh thì không có quần/váy riêng."""
        slots = {**self.look_defaults.get(gender, {}), **{k: v for k, v in look.items() if k in WEAR_SLOTS},
                 "hair_style": hair_style, "outfit": outfit}
        if self.is_one_piece(outfit):
            slots.pop("bottom", None)
        return slots

    @property
    def gender_id_set(self) -> set[str]:
        return {g.id.lower() for g in self.genders}

    @property
    def body_type_id_set(self) -> set[str]:
        return {b.id.lower() for b in self.body_types}

    @property
    def hair_style_id_set(self) -> set[str]:
        return {h.id.lower() for h in self.hair_styles}

    @property
    def outfit_id_set(self) -> set[str]:
        return {o.id.lower() for o in self.outfits}

    @property
    def hair_hex_set(self) -> set[str]:
        return {c.hex.lower() for c in self.hair_colors}

    @property
    def shirt_hex_set(self) -> set[str]:
        return {c.hex.lower() for c in self.shirt_colors}


# ---------- actions.json ----------
class MovementConfig(BaseModel):
    speed_px_per_sec: float = Field(gt=0)
    server_speed_tolerance: float = Field(ge=1)
    server_slack_px: float = Field(ge=0)
    max_elapsed_seconds: float = Field(gt=0)
    autosave_interval_seconds: float = Field(gt=0)
    autosave_min_distance_px: float = Field(ge=0)


class RateLimitRule(BaseModel):
    capacity: int = Field(ge=1)
    refill_per_second: float = Field(gt=0)


_REQUIRED_RATE_LIMITS = (
    "api_global", "auth", "avatar", "verify", "mail_to", "character_create", "position_save", "fishing", "farm_action", "shop",
    "housing", "guestbook", "social", "admin", "travel", "teleport", "island_view", "medicine", "vitals", "basket", "wardrobe",
    "pond", "jobs", "sea",
)
_REQUIRED_COOLDOWNS = ("position_save", "fishing_cast", "farm_action", "shop", "housing", "guestbook", "travel", "building_free", "medicine", "pond", "job", "sea")


class LoginProtection(BaseModel):
    max_failures: int = Field(ge=1)
    window_seconds: float = Field(gt=0)
    lock_seconds: float = Field(gt=0)


class EmailVerificationRules(BaseModel):
    code_minutes: int = Field(ge=1, le=60)
    max_attempts: int = Field(ge=1, le=10)
    resend_seconds: int = Field(ge=10)
    max_sends: int = Field(ge=1, le=10)


class ActionsConfig(BaseModel):
    movement: MovementConfig
    login_protection: LoginProtection
    email_verification: EmailVerificationRules
    cooldowns_seconds: dict[str, float]
    rate_limits: dict[str, RateLimitRule]

    @model_validator(mode="after")
    def _require_keys(self) -> "ActionsConfig":
        for key in _REQUIRED_RATE_LIMITS:
            if key not in self.rate_limits:
                raise ValueError(f"Thiếu rate_limits.{key}")
        for key in _REQUIRED_COOLDOWNS:
            if key not in self.cooldowns_seconds:
                raise ValueError(f"Thiếu cooldowns_seconds.{key}")
        return self


# ---------- leveling.json / skills.json ----------
class ExpCurve(BaseModel):
    base: int = Field(ge=1)
    growth: float = Field(ge=1)


class Perk(BaseModel):
    """Một lợi ích tăng theo cấp. levels: các mốc [cấp, mức giảm 0..1]; cấp ở giữa tính tăng đều, quá mốc cuối thì giữ nguyên."""

    text: str = Field(pattern=r"\{value\}")
    levels: list[tuple[int, float]] = Field(min_length=1)

    @model_validator(mode="after")
    def _ordered(self) -> "Perk":
        if self.levels[0][0] != 1:
            raise ValueError("Mốc đầu tiên phải là cấp 1")
        for (la, va), (lb, vb) in zip(self.levels, self.levels[1:]):
            if lb <= la or vb < va:
                raise ValueError("Các mốc phải tăng dần theo cấp và mức thưởng")
        if not all(0 <= v < 1 for _, v in self.levels):
            raise ValueError("Mức thưởng phải từ 0 tới dưới 1")
        return self

    def at(self, level: int) -> float:
        for (la, va), (lb, vb) in zip(self.levels, self.levels[1:]):
            if level < lb:
                return va + (vb - va) * max(0, level - la) / (lb - la)
        return self.levels[-1][1]


PerkId = Literal["stamina_less", "bite_faster", "action_faster", "walk_stamina_less"]


class ExpTrack(BaseModel):
    """Một loại kinh nghiệm (Tổng, Câu cá, Trồng cây & hoa): tên, màu, biểu tượng và lợi ích theo cấp."""

    name: str
    icon: str
    color: str = Field(pattern=r"^#[0-9a-f]{6}$")
    perks: dict[PerkId, Perk]


class LevelCurve(BaseModel):
    max_level: int = Field(ge=1)
    exp_curve: ExpCurve

    def exp_to_next(self, level: int) -> int:
        """Số exp cần để lên cấp tiếp theo tính từ cấp `level` (0 nếu đã tối đa)."""
        if level >= self.max_level:
            return 0
        return int(round(self.exp_curve.base * self.exp_curve.growth ** (level - 1)))


class LevelingConfig(LevelCurve, ExpTrack):
    """Cấp nhân vật (Tổng)."""


class SkillsConfig(LevelCurve):
    skills: dict[str, ExpTrack]

    @model_validator(mode="after")
    def _required(self) -> "SkillsConfig":
        for key in ("fishing", "farming"):
            if key not in self.skills:
                raise ValueError(f"Thiếu kỹ năng '{key}'")
        return self


# ---------- environment.json ----------
class ClockConfig(BaseModel):
    day_length_minutes: float = Field(gt=0)
    utc_offset_hours: float = Field(ge=-12, le=14)
    epoch: datetime

    @field_validator("epoch")
    @classmethod
    def _naive(cls, v: datetime) -> datetime:
        if v.tzinfo is not None:
            raise ValueError("epoch phải là thời điểm UTC không kèm múi giờ")
        return v


class PhaseDef(BaseModel):
    id: str
    name: str
    start_hour: float = Field(ge=0, le=24)
    end_hour: float = Field(ge=0, le=24)
    tint: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    alpha: float = Field(ge=0, le=1)


class WeatherVariant(BaseModel):
    """Kiểu cụ thể của một loại thời tiết (mưa phùn, giông bão...). Luật chơi vẫn tính theo loại gốc."""

    id: str = Field(max_length=32)
    name: str
    icon: str
    weight: float = Field(gt=0)
    temp: float = 0  # cộng thêm vào nhiệt độ ngoài trời
    wet: float = Field(default=1, ge=0)  # nhân với tốc độ bị ướt
    seasons: list[Season] = Field(default_factory=list)  # rỗng = mọi mùa
    hours: list[tuple[float, float]] = Field(default_factory=list)  # rỗng = cả ngày; (18, 5) là qua nửa đêm


class WeatherType(BaseModel):
    id: Weather
    name: str
    # Xác suất trung bình để tham khảo; xác suất thật theo từng mùa nằm ở seasons
    chance: float = Field(ge=0, le=1)
    variants: list[WeatherVariant] = Field(min_length=1)


class WeatherConfig(BaseModel):
    slot_minutes: int = Field(ge=1)
    seed: int
    forecast_slots: int = Field(ge=0, le=24)
    types: list[WeatherType] = Field(min_length=1)

    @model_validator(mode="after")
    def _sum(self) -> "WeatherConfig":
        total = sum(t.chance for t in self.types)
        if abs(total - 1) > 1e-6:
            raise ValueError(f"Tổng xác suất thời tiết phải bằng 1 (đang là {total})")
        for t in self.types:
            # Luôn phải có kiểu hợp lệ cho mọi giờ, mọi mùa: cần ít nhất một kiểu không giới hạn
            if all(v.seasons or v.hours for v in t.variants):
                raise ValueError(f"Thời tiết {t.id}: cần ít nhất một kiểu không giới hạn mùa và giờ")
        return self


class SeasonDef(BaseModel):
    id: Season
    name: str
    weather: dict[Weather, float]

    @model_validator(mode="after")
    def _sum(self) -> "SeasonDef":
        if abs(sum(self.weather.values()) - 1) > 1e-6:
            raise ValueError(f"Mùa {self.id}: tổng xác suất thời tiết phải bằng 1")
        return self


class SeasonsConfig(BaseModel):
    """Mỗi mùa kéo dài length_days ngày trong game, lặp theo thứ tự trong order."""

    length_days: float = Field(gt=0)
    order: list[SeasonDef] = Field(min_length=1)


class PuddleConfig(BaseModel):
    """Vũng nước: mưa bao lâu thì đầy, tạnh bao lâu thì khô (phút thật)."""

    fill_minutes: float = Field(gt=0)
    dry_minutes: float = Field(gt=0)


class EnvironmentConfig(BaseModel):
    clock: ClockConfig
    phases: list[PhaseDef]
    puddles: PuddleConfig
    weather: WeatherConfig
    seasons: SeasonsConfig

    @model_validator(mode="after")
    def _cover_day(self) -> "EnvironmentConfig":
        # Các pha phải phủ kín 0–24h liên tục
        spans = sorted((p.start_hour, p.end_hour) for p in self.phases)
        cursor = 0.0
        for start, end in spans:
            if start != cursor or end <= start:
                raise ValueError("phases phải phủ kín 0–24 giờ, không chồng/hở")
            cursor = end
        if cursor != 24:
            raise ValueError("phases phải kết thúc ở 24 giờ")
        return self


# ---------- fish.json ----------
Rarity = Literal["common", "rare", "epic", "legendary"]
RareTier = Literal["rare", "epic", "legendary"]


class FishingRules(BaseModel):
    reach_px: float = Field(gt=0)
    min_reel_seconds: float = Field(ge=0)
    max_reel_seconds: float = Field(gt=0)
    weather_bonus: float = Field(ge=1)
    season_bonus: float = Field(ge=1)
    off_season_mult: float = Field(gt=0, le=1)
    bait_match_mult: float = Field(ge=1)
    treasure_chance: float = Field(ge=0, lt=1)
    pity: PityRules
    price_by_size: tuple[float, float]  # hệ số giá của con nhỏ nhất và con to nhất trong loài


class RarityDef(BaseModel):
    name: str
    weight: float = Field(gt=0)
    color: str


class MinigameParams(BaseModel):
    fish_speed: float = Field(gt=0)
    progress_gain: float = Field(gt=0)
    progress_loss: float = Field(gt=0)


class MinigamePhysics(BaseModel):
    """Vật lý minigame câu cá (client dùng để mô phỏng; server chỉ kiểm tra thời gian)."""

    rise_accel: float = Field(gt=0)
    fall_accel: float = Field(gt=0)
    max_speed: float = Field(gt=0)
    start_progress: float = Field(gt=0, lt=1)
    # Không giữ liên tục quá lâu thì "dây chùng": cá trong vùng xanh cũng không tính tiến độ (chống ngồi im vẫn thắng)
    slack_seconds: float = Field(gt=0)


class FishingLocation(BaseModel):
    name: str
    water: Water
    depth: float = Field(gt=0)  # mét nước ở đây
    tiles: list[str] = Field(default_factory=list)  # trống: bản đồ tự khai báo ô nào là địa điểm này (fish_locations)
    minigame: MinigameParams


class RodDef(BaseModel):
    level: int = Field(ge=1)
    name: str
    price: int = Field(ge=0)
    required_fishing_level: int = Field(ge=1)
    bite_seconds: tuple[float, float]
    zone_size: float = Field(gt=0, lt=1)
    rarity_bonus: dict[Rarity, float]
    range_tiles: float = Field(gt=0)  # quăng xa nhất (ô)
    durability: int = Field(ge=1)  # số lần quăng tới khi gãy
    repair_cost: int = Field(ge=0)  # sửa từ 0 tới đầy; sửa dở trả theo phần đã mòn
    line_color: str
    water: list[Water] = Field(min_length=1)  # hợp nước ngọt / nước mặn
    pull_kg: float = Field(gt=0)
    sensitivity: float = Field(ge=0, le=1)
    max_depth: float = Field(gt=0)
    reel_speed: float = Field(gt=0)
    desc: str = ""
    craft: RodCraft | None = None  # chỉ chế tạo, không tiệm nào bán

    def repair_price(self, durability: int) -> int:
        return math.ceil(self.repair_cost * (self.durability - durability) / self.durability)


class CastingRules(BaseModel):
    cycle_seconds: float = Field(gt=0)  # thanh lực chạy một lượt 0 → 100%
    perfect_from: float = Field(gt=0, le=1)
    perfect_bite_mult: float = Field(gt=0, le=1)
    min_bite_seconds: float = Field(ge=1)  # cần, mồi, kỹ năng cộng dồn cũng không chờ ít hơn mức này
    far_from: float = Field(gt=0, le=1)
    far_rare_mult: float = Field(ge=1)
    low_durability: float = Field(gt=0, lt=1)  # còn dưới mức này thì cảnh báo
    bait_fill_to: int = Field(ge=1)  # nút "Mua đầy" mua cho tới khi có từng này
    max_bonus: dict[RareTier, float]  # trần của cần × mồi × quăng xa


class BaitDef(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]+$")
    name: str
    price: int = Field(ge=0)
    required_fishing_level: int = Field(ge=1)
    bite_faster: float = Field(ge=0, lt=1)
    rarity_bonus: dict[RareTier, float]
    color: str
    glow: bool = False
    desc: str = ""

    @property
    def item_code(self) -> str:
        return f"bait_{self.id}"


class FreeHelp(BaseModel):
    """Cứu trợ mỗi ngày một lần cho người hết xu."""

    bait: str
    bait_quantity: int = Field(ge=1)
    rod_level: int = Field(ge=1)


class FishDef(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]+$")
    name: str
    rarity: Rarity
    locations: list[str] = Field(min_length=1)
    hours: list[tuple[float, float]] = Field(min_length=1)
    weather: list[Literal["sunny", "rain"]]
    depth: tuple[float, float]  # mét; cần với tới depth[0] mới câu được
    seasons: list[Season] = Field(default_factory=list)  # mùa hay gặp hơn; trống = quanh năm như nhau
    baits: list[str] = Field(min_length=1)  # mồi ưa thích
    difficulty: float = Field(ge=1, le=10)
    price: int = Field(ge=0)
    exp: int = Field(ge=0)
    size: tuple[float, float]  # dài (cm)
    kg: tuple[float, float]
    color: str
    desc: str
    needs_fog: bool = False  # chỉ xuất hiện khi khu đang có sương mù
    drop: str | None = None  # vật phẩm rơi kèm
    min_rod_level: int = 1  # tính từ depth: cần thấp nhất với tới loài này


class FishConfig(BaseModel):
    config: FishingRules
    minigame_physics: MinigamePhysics
    rarities: dict[Rarity, RarityDef]
    locations: dict[str, FishingLocation]
    difficulty: DifficultyRules
    tension: TensionRules
    freshness: FreshnessRules
    areas: list[FishArea]
    treasures: list[TreasureDef]
    tackle: list[TackleDef]
    casting: CastingRules
    free_help: FreeHelp
    baits: list[BaitDef] = Field(min_length=1)
    rods: list[RodDef] = Field(min_length=1)
    fish: list[FishDef] = Field(min_length=1)

    @model_validator(mode="after")
    def _check(self) -> "FishConfig":
        levels = [r.level for r in self.rods]
        if levels != list(range(1, len(levels) + 1)):
            raise ValueError("rods phải có level liên tục từ 1")
        ids = [f.id for f in self.fish]
        if len(set(ids)) != len(ids):
            raise ValueError("Trùng id cá")
        if len(self.baits_by_id()) != len(self.baits):
            raise ValueError("Trùng id mồi câu")
        if self.free_help.bait not in self.baits_by_id() or self.free_help.rod_level > len(levels):
            raise ValueError("free_help có mồi hoặc cấp cần không tồn tại")
        for f in self.fish:
            for loc in f.locations:
                if loc not in self.locations:
                    raise ValueError(f"Cá {f.id}: địa điểm '{loc}' chưa định nghĩa")
            for start, end in f.hours:
                if not (0 <= start <= 24 and 0 <= end <= 24):
                    raise ValueError(f"Cá {f.id}: giờ không hợp lệ")
            reach = [r.level for r in self.rods if r.max_depth >= f.depth[0]]
            if not reach or f.depth[0] > f.depth[1]:
                raise ValueError(f"Cá {f.id}: độ sâu không hợp lệ hoặc không cần nào với tới")
            f.min_rod_level = min(reach)
            if bad := [loc for loc in f.locations if self.locations[loc].depth < f.depth[0]]:
                raise ValueError(f"Cá {f.id}: sống sâu hơn đáy của {bad}")
            if not (0 < f.kg[0] < f.kg[1]) or not (0 < f.size[0] < f.size[1]):
                raise ValueError(f"Cá {f.id}: khoảng cân nặng hoặc chiều dài không hợp lệ")
            if bad := set(f.baits) - set(self.baits_by_id()):
                raise ValueError(f"Cá {f.id}: mồi không tồn tại {sorted(bad)}")
        if bad := {loc for a in self.areas for loc in a.locations} ^ set(self.locations):
            raise ValueError(f"areas phải chia đủ mọi địa điểm câu: {sorted(bad)}")
        return self

    def tackle_by_id(self) -> dict[str, TackleDef]:
        return {t.id: t for t in self.tackle}

    def treasure_by_id(self) -> dict[str, TreasureDef]:
        return {t.id: t for t in self.treasures}

    def rod(self, level: int) -> RodDef:
        return self.rods[max(1, min(level, len(self.rods))) - 1]

    def baits_by_id(self) -> dict[str, BaitDef]:
        return {b.id: b for b in self.baits}

    def fish_by_id(self) -> dict[str, FishDef]:
        return {f.id: f for f in self.fish}


# ---------- crops.json ----------
class FarmingRules(BaseModel):
    reach_px: float = Field(gt=0)
    wet_duration_minutes: float = Field(gt=0)
    dry_growth_rate: float = Field(ge=0, le=1)
    wither_after_minutes: float = Field(gt=0)


class CropDef(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]+$")
    name: str
    seed_price: int = Field(ge=0)
    sell_price: int = Field(ge=0)
    grow_minutes: float = Field(gt=0)
    stages: list[str] = Field(min_length=2)
    yield_: tuple[int, int] = Field(alias="yield")
    exp: int = Field(ge=0)
    min_farming_level: int = Field(ge=1)
    shape: Literal["root", "grain", "flower", "bush", "pumpkin", "corn", "grape", "candy"]
    leaf: str
    produce: str
    harvests: int = Field(default=1, ge=1)  # hái được mấy lứa trước khi phải gieo lại
    regrow_minutes: float = Field(default=0, ge=0)

    @model_validator(mode="after")
    def _regrow(self) -> "CropDef":
        if self.harvests > 1 and not 0 < self.regrow_minutes <= self.grow_minutes:
            raise ValueError(f"{self.name}: hái nhiều lứa thì cần regrow_minutes, không dài hơn grow_minutes")
        return self


class CropsConfig(BaseModel):
    config: FarmingRules
    crops: list[CropDef] = Field(min_length=1)

    def crop_by_id(self) -> dict[str, CropDef]:
        return {c.id: c for c in self.crops}


# ---------- clothing.json ----------
_CLOTHING_CATEGORY = {"outfit": ("tops", "Áo & váy liền"), "bottom": ("bottoms", "Quần & chân váy"), "shoes": ("shoes", "Giày"),
                      "headwear": ("extras", "Phụ kiện"), "accessory": ("extras", "Phụ kiện")}


class ClothingItem(BaseModel):
    """Một dòng clothing.json: vừa là món trong tủ đồ "<type>:<id>", vừa là món trên kệ của tiệm `shop` (không có shop = chỉ tặng, như đồng phục)."""

    id: str = Field(pattern=r"^[a-z0-9_]{1,16}$")
    name: str
    shop: str | None = None
    type: Literal["outfit", "bottom", "shoes", "headwear", "accessory"]
    gender: Literal["unisex", "female", "male"] = "unisex"
    price: int | None = Field(default=None, ge=1)
    rarity: Literal["common", "rare", "epic", "legendary"] = "common"
    seasons: list[Season] = Field(default_factory=list)  # trống = bán và mặc quanh năm
    insulation: float = Field(default=0, ge=0, le=30)
    waterproof: float = Field(default=0, ge=0, le=100)
    breathability: float = Field(default=0, ge=0, le=15)
    weight_kg: float = Field(gt=0)
    daily_stock: int | None = Field(default=None, ge=1)
    one_piece: bool = False
    icon: str = "👕"
    # Ảnh trong frontend/assets/clothing (quy cách: ASSET_SPEC.md). Chưa có file thì vẽ bằng code theo art
    layer: str | None = Field(default=None, pattern=r"^[a-z0-9_]+\.png$")
    art: dict[str, Any] = Field(default_factory=dict)


class ClothingConfig(BaseModel):
    items: list[ClothingItem]


def _merge_clothing(raw: dict[str, Any], layers: Path) -> bytes:
    """Đưa clothing.json vào tủ đồ (character) và kệ hàng (shops). Trả về nội dung các ảnh để tính phiên bản."""
    character, shops = raw["character"], {s["id"]: s for s in raw["shops"]["shops"]}
    images = b""
    for item in ClothingConfig.model_validate(raw["clothing"]).items:
        option = item.model_dump(exclude={"shop", "type", "price", "daily_stock"}) | {"shop_only": True}
        path = layers / item.layer if item.layer else None
        if path and path.is_file():
            images += path.read_bytes()
        else:
            option["layer"] = None
        (character["outfits"] if item.type == "outfit" else character["look_options"][item.type]["options"]).append(option)
        if item.shop is None:
            continue
        shop = shops.get(item.shop)
        if shop is None or item.price is None:
            raise GameDataError(f"clothing.json: {item.id} bán ở tiệm không tồn tại '{item.shop}' hoặc chưa có giá")
        category, label = _CLOTHING_CATEGORY[item.type]
        if category not in {c["id"] for c in shop.setdefault("categories", [])}:
            shop["categories"].append({"id": category, "name": label})
        shop.setdefault("catalog", []).append(
            {"code": f"{item.type}:{item.id}", "category": category, "price": item.price, "daily_stock": item.daily_stock})
    return images


# ---------- jobs.json ----------
class JobRank(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]{1,16}$")
    name: str
    turns: int = Field(ge=0)  # số lượt đã xong để lên bậc này
    pay_mult: float = Field(ge=1)


class JobSpec(BaseModel):
    name: str
    icon: str = ""
    building: str
    uniforms: dict[str, str] = Field(default_factory=dict)  # bậc → món trong tủ đồ được tặng


class DeliverySpec(JobSpec):
    base_pay: float = Field(ge=0)
    pay_per_tile: float = Field(ge=0)
    base_seconds: float = Field(gt=0)
    seconds_per_tile: float = Field(gt=0)
    fast_share: float = Field(gt=0, lt=1)
    fast_bonus: float = Field(ge=0)
    min_tiles: float = Field(ge=0)
    parcels: list[str] = Field(min_length=1)
    destinations: list[str] = Field(min_length=2)


class TeaOption(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]{1,16}$")
    name: str


class MilkTeaSpec(JobSpec):
    customers: int = Field(ge=1, le=10)
    seconds: float = Field(gt=0)
    fast_share: float = Field(gt=0, lt=1)
    pay_per_part: float = Field(ge=0)
    tip_max: float = Field(ge=0)
    min_correct_share: float = Field(gt=0, le=1)  # pha sai quá nhiều thì lượt không có lương
    guests: list[str] = Field(min_length=1)
    teas: list[TeaOption] = Field(min_length=2)
    toppings: list[TeaOption] = Field(min_length=2)
    ices: list[TeaOption] = Field(min_length=2)

    @model_validator(mode="after")
    def _check(self) -> MilkTeaSpec:
        if len(self.guests) < self.customers:
            raise ValueError("milk_tea: ít tên khách hơn số khách một lượt")
        return self


class JobsConfig(BaseModel):
    """Việc làm ở thành phố."""

    daily_turns: int = Field(ge=1)
    reach_px: float = Field(gt=0)
    exp_per_turn: int = Field(ge=0)
    ranks: list[JobRank] = Field(min_length=1)
    delivery: DeliverySpec
    milk_tea: MilkTeaSpec

    @property
    def jobs(self) -> dict[str, JobSpec]:
        return {"delivery": self.delivery, "milk_tea": self.milk_tea}

    def rank_of(self, completed: int) -> JobRank:
        return max((r for r in self.ranks if r.turns <= completed), key=lambda r: r.turns)

    def rank_after(self, completed: int) -> JobRank | None:
        return min((r for r in self.ranks if r.turns > completed), key=lambda r: r.turns, default=None)

    @model_validator(mode="after")
    def _check(self) -> JobsConfig:
        turns = [r.turns for r in self.ranks]
        if turns[0] != 0 or turns != sorted(set(turns)):
            raise ValueError("ranks phải bắt đầu từ 0 lượt và tăng dần")
        for job in self.jobs.values():
            if set(job.uniforms) - {r.id for r in self.ranks}:
                raise ValueError(f"{job.name}: đồng phục cho bậc không có")
        return self


def walking_tiles(world: WorldConfig, start: tuple[float, float]) -> dict[tuple[int, int], float]:
    """Quãng đường đi bộ (số ô, đi chéo tính √2) từ một điểm tới mọi ô đi được."""
    s = world.tile_size
    first = (int(start[0] // s), int(start[1] // s))
    dist, todo = {first: 0.0}, [(0.0, first)]

    def open_tile(x: int, y: int) -> bool:
        ch = world.tile_char(x, y)
        return ch is not None and world.tiles[ch].walkable

    while todo:
        d, (x, y) = heapq.heappop(todo)
        if d > dist[x, y]:
            continue
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            n, step = (x + dx, y + dy), math.hypot(dx, dy)
            if not open_tile(*n) or (dx and dy and not (open_tile(x + dx, y) and open_tile(x, y + dy))):
                continue
            if d + step < dist.get(n, math.inf):
                dist[n] = d + step
                heapq.heappush(todo, (d + step, n))
    return dist


# ---------- travel.json ----------
class Station(BaseModel):
    map: str
    building: str


class TravelLine(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]{1,16}$")
    name: str
    icon: str = ""
    price: int = Field(ge=1)
    ride_seconds: float = Field(ge=0, le=20)
    between: tuple[str, str] = ("hub", "city")  # hai đầu tuyến (id bản đồ)

    def other_end(self, map_id: str) -> str | None:
        """Bản đồ ở đầu kia, None nếu tuyến không ghé bản đồ này."""
        if map_id not in self.between:
            return None
        return self.between[1] if self.between[0] == map_id else self.between[0]


class TeleportConfig(BaseModel):
    """Nút dịch chuyển: giá tới từng bản đồ, hồi chiêu, vòng rải người quanh điểm center."""

    cooldown_seconds: float = Field(gt=0)
    spread_tiles: int = Field(ge=0, le=5)
    prices: dict[str, int]

    @field_validator("prices")
    @classmethod
    def _not_negative(cls, v: dict[str, int]) -> dict[str, int]:
        if min(v.values(), default=0) < 0:
            raise ValueError("Giá dịch chuyển không được âm")
        return v


class TravelConfig(BaseModel):
    """Xe buýt, tàu, đò chạy giữa các trạm; nút dịch chuyển đi mọi nơi."""

    station_reach_px: float = Field(gt=0)
    ticket_minutes: float = Field(gt=0)
    stations: list[Station] = Field(min_length=2)
    lines: list[TravelLine] = Field(min_length=1)
    teleport: TeleportConfig

    def station(self, map_id: str) -> Station | None:
        return next((s for s in self.stations if s.map == map_id), None)

    def lines_from(self, map_id: str) -> list[TravelLine]:
        return [i for i in self.lines if map_id in i.between]

    def line(self, line_id: str) -> TravelLine | None:
        return next((i for i in self.lines if i.id == line_id), None)


# ---------- shops.json ----------
class ShopCategory(BaseModel):
    id: str
    name: str


class CatalogEntry(BaseModel):
    """Một món trên kệ: mã vật phẩm (seed_carrot) hoặc mã đồ mặc (outfit:puffer)."""

    code: str = Field(max_length=64)
    category: str
    price: int | None = Field(default=None, ge=1)  # trống = giá mua gốc của vật phẩm
    daily_stock: int | None = Field(default=None, ge=1)  # trống = không giới hạn; chung cho cả server, đầy lại mỗi ngày
    rotating: bool = False  # hàng luân phiên: mỗi ngày tiệm chỉ bày daily_items món trong số này


class SeasonDiscount(BaseModel):
    name: str
    season: Season
    percent: int = Field(ge=1, le=90)
    categories: list[str] = Field(default_factory=list)
    codes: list[str] = Field(default_factory=list)


class WantedRules(BaseModel):
    """Nhà hàng: mỗi ngày chỉ mua vài loài nhưng trả giá cao."""

    species: int = Field(ge=1)
    mult: float = Field(ge=1)
    min_freshness: float = Field(ge=0, le=1)


class ShopDef(BaseModel):
    id: str = Field(max_length=32)
    name: str
    building: str
    buys_categories: list[Literal["fish", "crop", "treasure"]] = Field(default_factory=list)
    buy_mult: dict[Water, float] = Field(default_factory=dict)  # hệ số thu mua cá nước ngọt / mặn
    price_swing: float = Field(default=0, ge=0, lt=0.5)  # giá bán và thu mua lên xuống tối đa chừng này mỗi ngày
    wanted: WantedRules | None = None
    services: bool = False  # quán vẫn phục vụ ăn uống như trước, thu mua ở nút riêng
    # Khung cửa hàng chung (giỏ hàng, thử đồ)
    categories: list[ShopCategory] = Field(default_factory=list)
    catalog: list[CatalogEntry] = Field(default_factory=list)
    discounts: list[SeasonDiscount] = Field(default_factory=list)
    fitting_room: bool = False
    seasonal: bool = False  # chỉ bày đồ đúng mùa (theo seasons của món)
    daily_items: int | None = Field(default=None, ge=1)  # mỗi ngày bày luân phiên chừng này món
    salon: bool = False  # làm tóc: thanh toán xong đổi kiểu/màu tóc ngay
    # Tiệm có giao diện riêng từ các giai đoạn trước
    sells_rods: bool = False  # bảng đồ câu: cần, mồi, phụ kiện lấy từ catalog
    repairs_rods: bool = False
    sells_bags: bool = False  # nâng cấp balo
    sells_furniture: bool = False
    sells_medicine: bool = False

    @model_validator(mode="after")
    def _check(self) -> "ShopDef":
        cats, codes = {c.id for c in self.categories}, [e.code for e in self.catalog]
        if len(codes) != len(set(codes)):
            raise ValueError(f"{self.id}: catalog có mã trùng")
        if self.salon and any(not c.startswith(("hair_style:", DYE_PREFIX)) for c in codes):
            raise ValueError(f"{self.id}: salon chỉ bán kiểu tóc và thuốc nhuộm")
        if unknown := {e.category for e in self.catalog} - cats:
            raise ValueError(f"{self.id}: danh mục chưa định nghĩa {sorted(unknown)}")
        for d in self.discounts:
            if unknown := (set(d.categories) - cats) | (set(d.codes) - set(codes)):
                raise ValueError(f"{self.id}: giảm giá '{d.name}' có mã lạ {sorted(unknown)}")
        return self

    def entry(self, code: str) -> CatalogEntry | None:
        return next((e for e in self.catalog if e.code == code), None)


class CarryLevel(BaseModel):
    held: Literal["basket", "bag_small", "bag_large"]
    min_items: int = Field(ge=1)


class BasketRules(BaseModel):
    expires_minutes: float = Field(gt=0)
    max_items: int = Field(ge=1, le=999)
    carry: list[CarryLevel] = Field(min_length=1)

    def held(self, count: int) -> str | None:
        """Vật cầm trên tay theo số món trong giỏ."""
        fit = [c for c in self.carry if count >= c.min_items]
        return max(fit, key=lambda c: c.min_items).held if fit else None


class ShopsConfig(BaseModel):
    interact_reach_px: float = Field(gt=0)
    basket: BasketRules
    shops: list[ShopDef]


# ---------- furniture.json ----------
FurnitureRarity = Literal["common", "rare", "epic", "legendary"]
Placement = Literal["floor", "rug", "wall", "tabletop", "garden"]


class NamedColor(BaseModel):
    name: str
    color: str


class StorageSpec(BaseModel):
    """Sức chứa gốc của tủ/kệ/hòm (nhân thêm HouseTemplate.storage_mult)."""

    max_kg: float = Field(gt=0)
    slots: int = Field(ge=1)


RoomType = Literal["studio", "living", "kitchen", "bathroom", "bedroom", "hall", "study", "balcony"]


class FurnitureDef(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]+$")
    name: str
    category: str
    style: str
    rarity: FurnitureRarity
    price: int = Field(ge=0)
    size: tuple[int, int]
    placement: Placement
    surface: bool
    rotatable: bool
    interact: Literal["sit", "sleep", "storage", "wardrobe"] | None
    storage: StorageSpec | None = None
    light: bool
    shape: str
    color: str
    accent: str
    min_level: int = Field(ge=1)
    rooms: list[RoomType] | None = None  # đồ chuyên dụng: chỉ đặt ở các loại phòng này
    outdoor: bool = False  # để được ngoài ban công
    found_only: bool = False  # chỉ vớt được khi câu cá, Xưởng Mộc không bán

    @model_validator(mode="after")
    def _check(self) -> "FurnitureDef":
        w, h = self.size
        if not (1 <= w <= 6 and 1 <= h <= 6):
            raise ValueError(f"{self.id}: kích thước phải trong 1..6")
        if self.placement in ("wall", "tabletop", "garden") and self.rotatable:
            raise ValueError(f"{self.id}: đồ treo tường/để bàn/sân vườn không được xoay")
        if self.placement in ("tabletop", "garden") and self.size != (1, 1):
            raise ValueError(f"{self.id}: đồ để bàn/sân vườn phải có kích thước 1x1")
        if (self.storage is not None) != (self.interact == "storage"):
            raise ValueError(f"{self.id}: đồ chứa phải có cả storage và interact = storage")
        if self.surface and self.placement != "floor":
            raise ValueError(f"{self.id}: chỉ đồ đặt sàn mới có mặt để đồ (surface)")
        return self


class FurnitureConfig(BaseModel):
    categories: dict[str, str]
    styles: dict[str, str]
    rarities: dict[FurnitureRarity, NamedColor]
    max_storage_per_item: int = Field(ge=1)
    items: list[FurnitureDef] = Field(min_length=1)

    @model_validator(mode="after")
    def _check(self) -> "FurnitureConfig":
        ids = [i.id for i in self.items]
        if len(set(ids)) != len(ids):
            raise ValueError("Trùng id nội thất")
        for i in self.items:
            if i.category not in self.categories:
                raise ValueError(f"{i.id}: danh mục '{i.category}' chưa định nghĩa")
            if i.style not in self.styles:
                raise ValueError(f"{i.id}: phong cách '{i.style}' chưa định nghĩa")
        return self

    def by_id(self) -> dict[str, FurnitureDef]:
        return {i.id: i for i in self.items}


# ---------- housing.json ----------
class HousingRules(BaseModel):
    max_houses_per_player: int = Field(ge=1)
    starting_template: str  # nhà tặng sẵn trên đảo riêng cho mọi người chơi
    upgrade_refund_ratio: float = Field(ge=0, le=1)
    furniture_sell_ratio: float = Field(ge=0, le=1)  # bán nội thất trong kho được bao nhiêu phần giá mua
    lot_reach_px: float = Field(gt=0)
    door_reach_px: float = Field(gt=0)
    wall_rows: int = Field(ge=1, le=4)
    max_ops_per_save: int = Field(ge=1)
    sign_max_length: int = Field(ge=1, le=40)
    guestbook_max_length: int = Field(ge=1, le=500)
    guestbook_page_size: int = Field(ge=1, le=100)
    layout_slots: int = Field(ge=1, le=10)


class FixtureUse(BaseModel):
    """Tác dụng khi dùng thiết bị (nối hệ thống sức khỏe); thời gian hồi tính ở server."""

    cooldown_minutes: float = Field(gt=0)
    stamina: float = Field(default=0, ge=0)
    warmth: float = Field(default=0, ge=0)
    dry: float = Field(default=0, ge=0, le=100)
    relief: float = Field(default=0, ge=0)
    cooks: bool = False  # cần một nông sản/cá trong túi; hồi thể lực như ăn sống × food_mult
    food_mult: float = Field(default=1, ge=1)
    message: str = ""


class FixtureSkin(BaseModel):
    id: str
    name: str
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    accent: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")


class FixtureType(BaseModel):
    name: str
    size: tuple[int, int]
    label: str = ""
    icon: str = ""
    use: FixtureUse | None = None
    skins: list[FixtureSkin] = Field(min_length=1)


class HouseRoom(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]+$", max_length=32)
    type: RoomType
    name: str = ""
    rect: tuple[int, int, int, int]

    def cells(self) -> list[tuple[int, int]]:
        x, y, w, h = self.rect
        return [(cx, cy) for cy in range(y, y + h) for cx in range(x, x + w)]


class HouseDoor(BaseModel):
    x: int
    y: int
    dir: Literal["h", "v"]


class HouseFixture(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]+$", max_length=32)
    type: str
    x: int
    y: int
    to: int | None = None


class HouseFloor(BaseModel):
    name: str
    grid: tuple[int, int]
    rooms: list[HouseRoom] = Field(min_length=1)
    open: list[tuple[str, str]] = Field(default_factory=list)
    doors: list[HouseDoor] = Field(default_factory=list)
    fixtures: list[HouseFixture] = Field(default_factory=list)


class HouseTemplate(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]+$")
    name: str
    tier: int = Field(ge=1)
    price: int = Field(ge=0)
    required_level: int = Field(ge=1)
    exit: tuple[int, int]  # ô cửa ra vào ở tầng trệt
    floors: list[HouseFloor] = Field(min_length=1, max_length=4)
    furniture_limit: int = Field(ge=1)
    garden_slots: int = Field(ge=0, le=8)
    storage_mult: float = Field(default=1, ge=1)  # nhà lớn hơn thì tủ chứa được nhiều hơn
    style: str
    description: str

    _sizes: dict[str, tuple[int, int]] = PrivateAttr(default_factory=dict)
    _plans: dict[Any, Any] = PrivateAttr(default_factory=dict)

    @model_validator(mode="after")
    def _check(self) -> "HouseTemplate":
        for kind in ("rooms", "fixtures"):
            ids = [x.id for f in self.floors for x in getattr(f, kind)]
            if len(ids) != len(set(ids)):
                raise ValueError(f"{self.id}: trùng id trong {kind}")
        for i, f in enumerate(self.floors):
            for s in f.fixtures:
                if (s.type == "stairs") != (s.to is not None):
                    raise ValueError(f"{self.id}/{s.id}: chỉ cầu thang mới có (và phải có) to")
                if s.to is not None and self.stairs(s.to, i) is None:
                    raise ValueError(f"{self.id}/{s.id}: tầng {s.to} không có thang quay lại tầng {i}")
        return self

    @property
    def plans(self) -> dict[Any, Any]:
        """Mặt bằng từng tầng đã tính sẵn (house_rules.plan_of)."""
        return self._plans

    def set_fixture_sizes(self, sizes: dict[str, tuple[int, int]]) -> None:
        self._sizes = sizes

    def fixture_size(self, kind: str) -> tuple[int, int]:
        return self._sizes[kind]

    def fixtures(self) -> dict[str, tuple[int, HouseFixture]]:
        """id thiết bị → (tầng, thiết bị)."""
        return {x.id: (i, x) for i, f in enumerate(self.floors) for x in f.fixtures}

    def stairs(self, floor: int, to: int) -> HouseFixture | None:
        """Thang ở tầng floor dẫn tới tầng to."""
        if not 0 <= floor < len(self.floors):
            return None
        return next((x for x in self.floors[floor].fixtures if x.to == to), None)


class HexOption(BaseModel):
    hex: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    name: str


class StyleOption(BaseModel):
    id: str
    name: str
    color: str | None = None
    pattern: str | None = None
    accent: str | None = None


class LightingOption(BaseModel):
    id: str
    name: str
    tint: str
    alpha: float = Field(ge=0, le=1)


class HouseDefaults(BaseModel):
    wall_color: str
    roof_color: str
    fence_style: str
    mailbox_style: str
    floor_style: str
    wallpaper: str
    lighting: str
    access: Literal["private", "friends", "public"]


class BeautyConfig(BaseModel):
    rarity_points: dict[FurnitureRarity, float]
    duplicate_decay: float = Field(gt=0, le=1)
    category_bonus: float
    style_bonus: float
    harmony_ratio: float = Field(gt=0, le=1)
    harmony_bonus: float
    custom_floor_bonus: float
    custom_wallpaper_bonus: float
    garden_item_bonus: float
    exterior_custom_bonus: float
    template_tier_bonus: float


class StartingFurniture(BaseModel):
    """Một món nội thất bày sẵn trong nhà tặng người mới."""

    furniture_id: str
    floor: int = 0
    layer: str = "floor"
    x: int
    y: int
    rotation: int = 0


class HousingConfig(BaseModel):
    rules: HousingRules
    # Từ data/house_templates.json
    templates: list[HouseTemplate] = Field(min_length=1)
    room_types: dict[RoomType, dict[str, Any]]
    fixture_types: dict[str, FixtureType]
    bed_use: FixtureUse
    fixture_reach_px: float = Field(gt=0)
    defaults: HouseDefaults
    starting_furniture: list[StartingFurniture] = Field(default_factory=list)
    wall_colors: list[HexOption]
    roof_colors: list[HexOption]
    fence_styles: list[StyleOption]
    mailbox_styles: list[StyleOption]
    floor_styles: list[StyleOption]
    wallpapers: list[StyleOption]
    lighting: list[LightingOption]
    lights_off_alpha: float = Field(ge=0, le=1)
    access_levels: list[StyleOption]
    beauty: BeautyConfig

    @model_validator(mode="after")
    def _defaults_exist(self) -> "HousingConfig":
        d = self.defaults
        checks = [
            (d.wall_color.lower(), {c.hex.lower() for c in self.wall_colors}, "wall_color"),
            (d.roof_color.lower(), {c.hex.lower() for c in self.roof_colors}, "roof_color"),
            (d.fence_style, {s.id for s in self.fence_styles}, "fence_style"),
            (d.mailbox_style, {s.id for s in self.mailbox_styles}, "mailbox_style"),
            (d.floor_style, {s.id for s in self.floor_styles}, "floor_style"),
            (d.wallpaper, {s.id for s in self.wallpapers}, "wallpaper"),
            (d.lighting, {s.id for s in self.lighting}, "lighting"),
        ]
        for value, allowed, name in checks:
            if value not in allowed:
                raise ValueError(f"defaults.{name} = '{value}' không có trong danh sách lựa chọn")
        tiers = [t.tier for t in self.templates]
        if len(set(tiers)) != len(tiers):
            raise ValueError("Các mẫu nhà phải có tier khác nhau")
        for t in self.templates:
            unknown = {x.type for _, x in t.fixtures().values()} - set(self.fixture_types)
            if unknown or any(r.type not in self.room_types for f in t.floors for r in f.rooms):
                raise ValueError(f"{t.id}: loại thiết bị hoặc loại phòng chưa định nghĩa {unknown or ''}")
            t.set_fixture_sizes({k: v.size for k, v in self.fixture_types.items()})
        for r in self.room_types.values():
            r.setdefault("outdoor", False)
        return self

    def template(self, template_id: str) -> HouseTemplate | None:
        return next((t for t in self.templates if t.id == template_id), None)


# ---------- realtime.json ----------
class WebSocketConfig(BaseModel):
    auth_timeout_seconds: float = Field(gt=0)
    tick_hz: float = Field(gt=0, le=60)
    interest_radius_px: float = Field(gt=0)
    max_move_hz: float = Field(gt=0)
    max_message_bytes: int = Field(ge=128)
    max_messages_per_second: float = Field(gt=0)
    db_flush_seconds: float = Field(gt=0)
    idle_timeout_seconds: float = Field(gt=0)
    client_send_hz: float = Field(gt=0)
    interpolation_delay_ms: int = Field(ge=0)
    violation_window_seconds: float = Field(gt=0)
    violation_kick_threshold: int = Field(ge=1)
    max_connections_per_ip: int = Field(default=8, ge=1)


class ChatConfig(BaseModel):
    max_length: int = Field(ge=1, le=500)
    rate_capacity: int = Field(ge=1)
    rate_refill_per_second: float = Field(gt=0)
    history_size: int = Field(ge=0)
    bubble_seconds: float = Field(gt=0)
    replacement: str
    banned_words: list[str]
    # Chat chỉ được tính vào nhiệm vụ/thành tựu tối đa 1 lần mỗi khoảng này (chống spam cày thưởng)
    count_every_seconds: float = Field(default=20, ge=0)


class LeaderboardKind(BaseModel):
    name: str
    unit: str


class LeaderboardConfig(BaseModel):
    cache_seconds: float = Field(gt=0)
    size: int = Field(ge=1, le=100)
    kinds: dict[Literal["coins", "level", "fishing", "farming", "beauty"], LeaderboardKind]


class RealtimeConfig(BaseModel):
    websocket: WebSocketConfig
    chat: ChatConfig
    leaderboard: LeaderboardConfig
    online_cache_seconds: float = Field(gt=0)


# ---------- npcs.json ----------
class NpcDef(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]+$")
    name: str
    title: str
    map: str = "hub"
    tips: list[str] = Field(default_factory=list)  # mẹo nói thêm khi trò chuyện
    hair: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    shirt: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    speed_px_per_sec: float = Field(gt=0)
    path: list[tuple[int, int]] = Field(min_length=2)
    greetings: list[str] = Field(min_length=1)


class NpcConfig(BaseModel):
    interact_reach_px: float = Field(gt=0)
    server_reach_slack_px: float = Field(ge=0)
    npcs: list[NpcDef] = Field(min_length=1)

    def by_id(self) -> dict[str, NpcDef]:
        return {n.id: n for n in self.npcs}


# ---------- quests.json / achievements.json ----------
class Reward(BaseModel):
    coins: int = Field(default=0, ge=0)
    exp: int = Field(default=0, ge=0)
    items: dict[str, int] = Field(default_factory=dict)


class QuestDef(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]+$")
    npc: str
    title: str
    event: str
    count: int = Field(ge=1)
    filter: dict[str, list[str]] = Field(default_factory=dict)
    reward: Reward


class QuestSettings(BaseModel):
    reset_hour: int = Field(ge=0, le=23)
    per_npc_per_day: int = Field(ge=1)


class QuestsConfig(BaseModel):
    settings: QuestSettings
    events: dict[str, str]
    quests: list[QuestDef] = Field(min_length=1)

    @model_validator(mode="after")
    def _check(self) -> "QuestsConfig":
        ids = [q.id for q in self.quests]
        if len(set(ids)) != len(ids):
            raise ValueError("Trùng id nhiệm vụ")
        for q in self.quests:
            if q.event not in self.events:
                raise ValueError(f"Nhiệm vụ {q.id}: sự kiện '{q.event}' chưa khai báo")
        return self

    def by_id(self) -> dict[str, QuestDef]:
        return {q.id: q for q in self.quests}


class AchievementDef(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]+$")
    name: str
    description: str
    icon: str
    stat: str
    threshold: int = Field(ge=1)
    reward: Reward


class AchievementsConfig(BaseModel):
    achievements: list[AchievementDef] = Field(min_length=1)


# ---------- world.json (sảnh chính) + home_island.json (đảo riêng) ----------
HUB_MAP = "hub"
HOME_MAP = "home"
CITY_MAP = "city"
MARSH_MAP = "marsh"
HARBOR_MAP = "harbor"
TOWN_MAPS = (HUB_MAP, CITY_MAP, MARSH_MAP, HARBOR_MAP)  # nơi công cộng: gặp người khác, chat, có cửa tiệm


class IslandsConfig(BaseModel):
    """Luật đi thuyền và ngắm đảo (home_island.json → rules)."""
    dock_reach_px: float = Field(default=56, gt=0)
    view_reach_px: float = Field(default=120, gt=0)

class TileDef(BaseModel):
    name: str
    walkable: bool
    color: str
    speed: float = Field(default=1, gt=0, le=1)  # lội nước thì đi chậm
    soak: float = Field(default=0, ge=0)  # độ ướt tăng mỗi phút khi đứng ở đây


class Point(BaseModel):
    x: float
    y: float


class DockDef(BaseModel):
    """Bến thuyền: đứng trong tầm của hình chữ nhật này thì đi được sang bản đồ "to"."""
    id: str
    x: int
    y: int
    w: int = Field(gt=0)
    h: int = Field(gt=0)
    to: str
    label: str


class LotDef(BaseModel):
    x: int
    y: int
    w: int = Field(ge=3)
    h: int = Field(ge=3)


class WorldConfig(BaseModel):
    map_id: str
    name: str
    tile_size: int = Field(gt=0)
    width: int = Field(gt=0)
    height: int = Field(gt=0)
    spawn: Point
    # Điểm đặt chân khi đi thuyền tới bản đồ này
    arrival: Point
    # Khu trung tâm: nơi xuất hiện khi dịch chuyển
    center: Point
    tiles: dict[str, TileDef]
    zones: list[dict[str, Any]]
    buildings: list[dict[str, Any]] = Field(default_factory=list)
    towers: list[dict[str, Any]] = Field(default_factory=list)  # nhà cao tầng (có tên để giao hàng tới)
    fountain: dict[str, Any] | None = None
    house_lots: list[dict[str, Any]] = Field(default_factory=list)
    # Lô nhà riêng (chỉ có trên đảo nhà): 2 hàng trên là thân nhà, phần còn lại là vườn
    home_lot: LotDef | None = None
    docks: list[DockDef] = Field(default_factory=list)
    # Ô nước nào là địa điểm câu nào; trống thì theo tiles trong fish.json
    fish_locations: dict[str, str] = Field(default_factory=dict)
    rows: list[str]

    @model_validator(mode="after")
    def _check_grid(self) -> "WorldConfig":
        if len(self.rows) != self.height:
            raise ValueError(f"Số hàng bản đồ ({len(self.rows)}) khác height ({self.height})")
        for i, row in enumerate(self.rows):
            if len(row) != self.width:
                raise ValueError(f"Hàng {i} dài {len(row)}, cần {self.width}")
            unknown = set(row) - set(self.tiles)
            if unknown:
                raise ValueError(f"Hàng {i} có ký tự ô chưa định nghĩa: {unknown}")
        return self

    @property
    def pixel_width(self) -> int:
        return self.width * self.tile_size

    @property
    def pixel_height(self) -> int:
        return self.height * self.tile_size

    def tile_char(self, tx: int, ty: int) -> str | None:
        if 0 <= tx < self.width and 0 <= ty < self.height:
            return self.rows[ty][tx]
        return None

    def tile_at(self, x: float, y: float) -> str | None:
        """Ký tự ô tại tọa độ pixel, hoặc None nếu ra ngoài bản đồ."""
        if x < 0 or y < 0:
            return None
        return self.tile_char(int(x // self.tile_size), int(y // self.tile_size))

    def is_walkable(self, x: float, y: float) -> bool:
        tile = self.tile_at(x, y)
        return tile is not None and self.tiles[tile].walkable

    def tile_center(self, tx: int, ty: int) -> tuple[float, float]:
        s = self.tile_size
        return tx * s + s / 2, ty * s + s / 2

    def zone_at(self, x: float, y: float) -> dict[str, Any] | None:
        tx, ty = x / self.tile_size, y / self.tile_size
        for z in self.zones:
            if z["x"] <= tx < z["x"] + z["w"] and z["y"] <= ty < z["y"] + z["h"]:
                return z
        return None

    def home_door(self) -> tuple[float, float]:
        """Cửa nhà riêng: giữa cạnh dưới thân nhà (2 hàng ô trên cùng của lô)."""
        lot = self.home_lot
        if lot is None:
            raise ValueError("Bản đồ này không có lô nhà riêng")
        s = self.tile_size
        return (lot.x + lot.w / 2) * s, (lot.y + 2) * s

    def building_door(self, name: str) -> tuple[float, float] | None:
        """Tọa độ cửa (giữa cạnh dưới) của tòa nhà theo tên."""
        for b in [*self.buildings, *self.towers]:
            if b["name"] == name:
                s = self.tile_size
                return (b["x"] + b["w"] / 2) * s, (b["y"] + b["h"]) * s
        return None


# ---------- items.json: khối lượng, balo, phí giao hàng ----------
class LoadRules(BaseModel):
    heavy_from: float = Field(gt=0, lt=1)
    speed_mult: float = Field(gt=0, le=1)
    stamina_mult: float = Field(ge=1)


class Backpack(BaseModel):
    level: int
    name: str
    slots: int = Field(ge=1)
    max_kg: float = Field(gt=0)
    price: int = Field(ge=0)


class DeliveryRules(BaseModel):
    base_fee: int = Field(ge=0)
    fee_per_kg: float = Field(ge=0)


class BigFishStack(BaseModel):
    from_kg: float = Field(gt=0)
    stack: int = Field(ge=1)


class CarryConfig(BaseModel):
    stack_size: int = Field(ge=1)
    big_fish_stacks: list[BigFishStack] = Field(default_factory=list)  # cá to chiếm nhiều ô hơn
    load: LoadRules
    backpacks: list[Backpack] = Field(min_length=1)
    delivery: DeliveryRules
    weights_kg: dict[str, float]

    @model_validator(mode="after")
    def _check(self) -> "CarryConfig":
        if [b.level for b in self.backpacks] != list(range(1, len(self.backpacks) + 1)):
            raise ValueError("backpacks phải có level liên tục từ 1")
        for a, b in zip(self.backpacks, self.backpacks[1:]):
            if b.slots < a.slots or b.max_kg < a.max_kg:
                raise ValueError(f"{b.name} phải chứa được nhiều hơn {a.name}")
        if bad := [c for c, kg in self.weights_kg.items() if not kg > 0]:
            raise ValueError(f"khối lượng phải lớn hơn 0: {bad}")
        return self

    def backpack(self, level: int) -> Backpack:
        return self.backpacks[min(max(level, 1), len(self.backpacks)) - 1]

    def stack_of(self, code: str) -> int:
        """Một ô chứa được bao nhiêu món này."""
        if not code.startswith(("fish_", BIG_FISH)):
            return self.stack_size
        kg = self.weights_kg.get(code, 0)
        return min([self.stack_size, *(s.stack for s in self.big_fish_stacks if kg >= s.from_kg)])

    def measure(self, contents: dict[str, int]) -> tuple[float, int]:
        """(tổng kg, số ô đã dùng). Mỗi ô chứa tối đa stack_of món cùng loại."""
        kg = sum(self.weights_kg.get(code, 0) * qty for code, qty in contents.items())
        # Nông sản đột biến xếp chung ô với cây thường cùng loại, không thì vài quả lạ đã đầy túi
        piles: dict[str, int] = {}
        for code, qty in contents.items():
            piles[base_code(code)] = piles.get(base_code(code), 0) + qty
        return round(kg, 3), sum(math.ceil(qty / self.stack_of(code)) for code, qty in piles.items())

    def room_for(self, contents: dict[str, int], code: str, max_kg: float, max_slots: int) -> int:
        """Còn nhận thêm được bao nhiêu món này, theo cả khối lượng lẫn số ô."""
        kg, slots = self.measure(contents)
        have = sum(qty for c, qty in contents.items() if base_code(c) == base_code(code))
        stack = self.stack_of(code)
        spare = -have % stack
        by_slot = spare + max(0, max_slots - slots) * stack
        return max(0, min(by_slot, math.floor((max_kg - kg) / self.weights_kg[code] + 1e-6)))


# ---------- pond.json: ao cá ở đảo nhà ----------
BIG_FISH = "bigfish_"  # mã vật phẩm của cá nuôi đã lớn (bán được giá hơn)


class PondLevel(BaseModel):
    level: int
    capacity: int = Field(ge=1)
    price: int = Field(ge=0)


class PondSize(BaseModel):
    id: str
    name: str
    after_fed_hours: float = Field(ge=0)  # tổng số giờ được no để đạt cỡ này
    scale: float = Field(gt=0)


class PondSpecies(BaseModel):
    style: str
    length: int = Field(ge=8, le=80)


class PondConfig(BaseModel):
    levels: list[PondLevel] = Field(min_length=1)
    fed_hours: float = Field(gt=0)
    sizes: list[PondSize] = Field(min_length=2)
    large_price_mult: float = Field(ge=1)
    nickname_max_length: int = Field(ge=1, le=32)
    styles: dict[str, dict[str, Any]]  # thông số bơi, chỉ client dùng
    species: dict[str, PondSpecies]

    @model_validator(mode="after")
    def _check(self) -> "PondConfig":
        if [p.level for p in self.levels] != list(range(1, len(self.levels) + 1)):
            raise ValueError("levels phải có level liên tục từ 1")
        if any(b.capacity <= a.capacity for a, b in zip(self.levels, self.levels[1:])):
            raise ValueError("ao cấp sau phải chứa nhiều cá hơn")
        hours = [s.after_fed_hours for s in self.sizes]
        if hours[0] != 0 or any(b <= a for a, b in zip(hours, hours[1:])):
            raise ValueError("sizes phải bắt đầu từ 0 giờ và tăng dần")
        if bad := [k for k, s in self.species.items() if s.style not in self.styles]:
            raise ValueError(f"species có style chưa định nghĩa: {bad}")
        return self

    def capacity(self, level: int) -> int:
        return self.levels[min(max(level, 1), len(self.levels)) - 1].capacity


# ---------- profile.json (trang cá nhân) ----------
class ProfileTheme(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]{1,16}$")
    name: str
    from_color: str = Field(alias="from", pattern=r"^#[0-9a-f]{6}$")
    to: str = Field(pattern=r"^#[0-9a-f]{6}$")
    accent: str = Field(pattern=r"^#[0-9a-f]{6}$")


class ProfilePattern(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]{1,16}$")
    name: str


class ProfileConfig(BaseModel):
    bio_max_length: int = Field(ge=1, le=300)
    status_max_length: int = Field(ge=1, le=80)
    showcase_slots: int = Field(ge=1, le=12)
    default_theme: str
    default_pattern: str
    themes: list[ProfileTheme] = Field(min_length=1)
    patterns: list[ProfilePattern] = Field(min_length=1)

    @model_validator(mode="after")
    def _check(self) -> "ProfileConfig":
        if self.default_theme not in self.theme_ids or self.default_pattern not in self.pattern_ids:
            raise ValueError("default_theme/default_pattern phải có trong danh sách")
        return self

    @property
    def theme_ids(self) -> set[str]:
        return {t.id for t in self.themes}

    @property
    def pattern_ids(self) -> set[str]:
        return {p.id for p in self.patterns}


# ---------- city_life.json: xe cộ và người đi đường (máy người chơi tự tính theo giờ server) ----------
class VehicleSpec(BaseModel):
    length: int = Field(gt=0)
    max_speed: float = Field(gt=0)
    cruise: float = Field(gt=0)

    @model_validator(mode="after")
    def _check(self) -> "VehicleSpec":
        if self.cruise >= self.max_speed:
            raise ValueError("cruise phải nhỏ hơn max_speed để xe còn đuổi kịp giờ sau khi dừng đèn")
        return self


class TrafficRoute(BaseModel):
    id: str
    path: list[tuple[float, float]] = Field(min_length=2)
    fleet: list[str] = Field(min_length=1)


class Walker(BaseModel):
    id: str
    speed: float = Field(gt=0)
    path: list[list[Any]] = Field(min_length=2)  # [ô x, ô y] hoặc [x, y, số giây dừng, look | sit]


class FireworkShow(BaseModel):
    """Giờ bắn pháo hoa trên nóc tháp (giờ trong game), cứ every_minutes phút một màn."""

    from_hour: float = Field(ge=0, le=24)
    to_hour: float = Field(ge=0, le=24)
    every_minutes: float = Field(gt=0)
    seconds: float = Field(gt=0)
    gap_seconds: float = Field(gt=0)


class TowerSpec(BaseModel):
    building: str
    fireworks: FireworkShow


class CityLifeConfig(BaseModel):
    vehicles: dict[str, VehicleSpec]
    routes: list[TrafficRoute]
    walkers: list[Walker] = Field(min_length=10, max_length=15)
    tower: TowerSpec

    @model_validator(mode="after")
    def _check(self) -> "CityLifeConfig":
        if bad := {k for r in self.routes for k in r.fleet} - set(self.vehicles):
            raise ValueError(f"tuyến xe dùng loại xe chưa khai báo: {sorted(bad)}")
        return self


# ---------- Danh mục vật phẩm (dựng từ fish.json + crops.json) ----------
class ItemDef(BaseModel):
    code: str
    name: str
    category: Literal["fish", "crop", "seed", "medicine", "bait", "treasure", "gear"]
    ref_id: str
    sell_price: int
    buy_price: int | None
    color: str
    weight: float = 0  # kg, từ items.json
    stack: int = 50  # số món mỗi ô


def _build_items(fish: FishConfig, crops: CropsConfig, medicines: MedicinesConfig, pond: PondConfig, garden: GardenConfig) -> dict[str, ItemDef]:
    items: dict[str, ItemDef] = {}
    for f in fish.fish:
        items[f"fish_{f.id}"] = ItemDef(code=f"fish_{f.id}", name=f.name, category="fish", ref_id=f.id,
                                        sell_price=f.price, buy_price=None, color=f.color)
        items[f"{BIG_FISH}{f.id}"] = ItemDef(code=f"{BIG_FISH}{f.id}", name=f"{f.name} (lớn)", category="fish", ref_id=f.id,
                                             sell_price=round(f.price * pond.large_price_mult), buy_price=None, color=f.color)
    for c in crops.crops:
        items[f"crop_{c.id}"] = ItemDef(code=f"crop_{c.id}", name=c.name, category="crop", ref_id=c.id,
                                        sell_price=c.sell_price, buy_price=None, color=c.produce)
        items[f"seed_{c.id}"] = ItemDef(code=f"seed_{c.id}", name=f"Hạt {c.name.lower()}", category="seed",
                                        ref_id=c.id, sell_price=0, buy_price=c.seed_price, color=c.leaf)
        for size in (None, *garden.size.tiers):
            for color, weather in ((None, None), *garden.mutations.combos()):
                code = f"crop_{c.id}{garden.mutations.suffix(color, weather)}{SEP + size.id if size else ''}"
                if code in items:
                    continue
                name = " ".join(filter(None, (c.name, size and size.name, garden.mutations.label(color, weather))))
                price = c.sell_price * garden.mutations.price_mult(color, weather) * (size.price if size else 1)
                items[code] = ItemDef(code=code, name=name, category="crop", ref_id=c.id, sell_price=round(price), buy_price=None, color=c.produce)
    for g in garden.gear:
        items[f"{GEAR}{g.id}"] = ItemDef(code=f"{GEAR}{g.id}", name=g.name, category="gear", ref_id=g.id, sell_price=0, buy_price=g.price, color=g.color)
    for b in fish.baits:
        items[b.item_code] = ItemDef(code=b.item_code, name=b.name, category="bait", ref_id=b.id,
                                     sell_price=0, buy_price=b.price, color=b.color)
    for t in fish.treasures:
        if t.kind == "item":
            items[f"treasure_{t.id}"] = ItemDef(code=f"treasure_{t.id}", name=t.name, category="treasure", ref_id=t.id,
                                                sell_price=t.price, buy_price=None, color=t.color)
    for m in medicines.medicines:
        items[f"med_{m.id}"] = ItemDef(code=f"med_{m.id}", name=m.name, category="medicine", ref_id=m.id,
                                       sell_price=0, buy_price=m.price, color=m.color)
    return items


_FILES = (
    "character", "actions", "leveling", "world", "home_island", "environment", "skills", "fish", "crops", "shops",
    "furniture", "housing", "house_templates", "realtime", "npcs", "quests", "achievements",
    "stamina_costs", "vitals", "climate", "illnesses", "medicines", "items",
    "city", "city_life", "clothing", "travel", "pond", "jobs", "profile", "zone_maps", "zones", "sea", "rods", "contests", "garden",
)


class GameData:
    """Gói toàn bộ số liệu game đã được kiểm tra."""

    def __init__(self, data_dir: Path) -> None:
        self.data_dir = data_dir
        raw: dict[str, Any] = {}
        # Tính cả file này: public_payload đổi cấu trúc thì trình duyệt không được dùng bản cũ trong cache
        hasher = hashlib.sha256(Path(__file__).read_bytes())
        for name in _FILES:
            path = data_dir / f"{name}.json"
            try:
                content = path.read_bytes()
                raw[name] = json.loads(content.decode("utf-8"))
            except FileNotFoundError as exc:
                raise GameDataError(f"Không tìm thấy file số liệu: {path}") from exc
            except json.JSONDecodeError as exc:
                raise GameDataError(f"File {path.name} không phải JSON hợp lệ: {exc}") from exc
            hasher.update(content)
        try:
            hasher.update(_merge_clothing(raw, get_settings().frontend_dir / "assets" / "clothing"))
            self.character = CharacterConfig.model_validate(raw["character"])
            self.actions = ActionsConfig.model_validate(raw["actions"])
            self.leveling = LevelingConfig.model_validate(raw["leveling"])
            # world.json = Sảnh chính (dùng chung, gặp gỡ, mua bán); home_island.json = khuôn đảo riêng của mỗi người
            self.world = WorldConfig.model_validate(raw["world"])
            self.home = WorldConfig.model_validate(raw["home_island"])
            self.city = WorldConfig.model_validate(raw["city"])
            self.zone_maps = [WorldConfig.model_validate(m) for m in raw["zone_maps"]["maps"]]
            self.zones = ZonesConfig.model_validate(raw["zones"])
            self.sea = SeaConfig.model_validate(raw["sea"])
            self.travel = TravelConfig.model_validate(raw["travel"])
            self.islands = IslandsConfig.model_validate(raw["home_island"].get("rules", {}))
            self.environment = EnvironmentConfig.model_validate(raw["environment"])
            self.skills = SkillsConfig.model_validate(raw["skills"])
            # rods.json tách riêng cho dễ chỉnh, nhưng trong code cần câu vẫn là một phần của số liệu câu cá
            raw["fish"] |= {"rods": raw["rods"]["rods"], "tackle": raw["rods"]["tackle"]}
            self.fish = FishConfig.model_validate(raw["fish"])
            for f in raw["fish"]["fish"]:
                f["min_rod_level"] = self.fish.fish_by_id()[f["id"]].min_rod_level
            self.contests = ContestConfig.model_validate(raw["contests"])
            self.crops = CropsConfig.model_validate(raw["crops"])
            self.garden = GardenConfig.model_validate(raw["garden"])
            self.shops = ShopsConfig.model_validate(raw["shops"])
            self.furniture = FurnitureConfig.model_validate(raw["furniture"])
            raw["housing"].update({k: v for k, v in raw["house_templates"].items() if not k.startswith("_")})
            self.housing = HousingConfig.model_validate(raw["housing"])
            self.realtime = RealtimeConfig.model_validate(raw["realtime"])
            self.npcs = NpcConfig.model_validate(raw["npcs"])
            self.quests = QuestsConfig.model_validate(raw["quests"])
            self.achievements = AchievementsConfig.model_validate(raw["achievements"])
            self.stamina_costs = StaminaCosts.model_validate(raw["stamina_costs"])
            for key, act in self.stamina_costs.actions.items():
                if act.skill is not None and act.skill not in self.skills.skills:
                    raise ValueError(f"stamina_costs.{key}: không có kỹ năng '{act.skill}'")
                if act.cooldown is not None and act.cooldown not in self.actions.cooldowns_seconds:
                    raise ValueError(f"stamina_costs.{key}: không có cooldown '{act.cooldown}'")
            self.vitals = VitalsConfig.model_validate(raw["vitals"])
            self.climate = ClimateConfig.model_validate(raw["climate"])
            self.illnesses = IllnessConfig.model_validate(raw["illnesses"])
            self.medicines = MedicinesConfig.model_validate(raw["medicines"])
            self.carry = CarryConfig.model_validate(raw["items"])
            self.pond = PondConfig.model_validate(raw["pond"])
            self.profile = ProfileConfig.model_validate(raw["profile"])
            self.city_life = CityLifeConfig.model_validate(raw["city_life"])
            self.jobs = JobsConfig.model_validate(raw["jobs"])
        except ValidationError as exc:
            raise GameDataError(f"Số liệu trong data/ không hợp lệ:\n{exc}") from exc

        self.items = _build_items(self.fish, self.crops, self.medicines, self.pond, self.garden)
        self.carry.weights_kg |= {f"{GEAR}{g.id}": g.weight for g in self.garden.gear}
        for code in self.items:
            if SEP in code:  # đột biến nặng như cây thường, trái bự thì nặng hơn
                heavy = next((t.weight for t in self.garden.size.tiers if code.endswith(SEP + t.id)), 1)
                self.carry.weights_kg[code] = round(self.carry.weights_kg.get(base_code(code), 0) * heavy, 3)
        if diff := {c for c in self.items if not c.startswith(BIG_FISH)} ^ set(self.carry.weights_kg):
            raise GameDataError(f"items.json → weights_kg thiếu hoặc thừa vật phẩm: {sorted(diff)}")
        if diff := set(self.pond.species) ^ set(self.fish.fish_by_id()):
            raise GameDataError(f"pond.json → species thiếu hoặc thừa loài cá: {sorted(diff)}")
        for f in self.fish.fish:
            self.carry.weights_kg[f"{BIG_FISH}{f.id}"] = self.carry.weights_kg[f"fish_{f.id}"]
        for code, item in self.items.items():
            item.weight = self.carry.weights_kg[code]
            item.stack = self.carry.stack_of(code)
        self.wear: dict[str, ChoiceOption] = {
            f"{slot}:{o.id}": o for slot in WEAR_SLOTS for o in self.character.wear_options(slot)
        } | {f"{DYE_PREFIX}{d.id}": ChoiceOption(id=d.id, name=f"Nhuộm màu {d.name[0].lower()}{d.name[1:]}", icon="🎨") for d in self.character.all_dyes}
        self.maps: dict[str, WorldConfig] = {m.map_id: m for m in (self.world, self.home, self.city, *self.zone_maps)}
        self._cross_check()
        self.raw = raw
        self.version = hasher.hexdigest()[:12]

    def map(self, map_id: str) -> WorldConfig | None:
        return self.maps.get(map_id)

    def shop_map(self, shop: ShopDef) -> str:
        """Bản đồ có tòa nhà của tiệm (tên tòa nhà không trùng giữa các bản đồ)."""
        return next(m.map_id for m in self.maps.values() if m.building_door(shop.building))

    def _delivery_tiles(self) -> dict[str, float]:
        """Đường đi bộ từ bưu cục tới cửa từng nơi nhận hàng (số ô)."""
        cfg, city = self.jobs.delivery, self.city
        for job in self.jobs.jobs.values():
            if city.building_door(job.building) is None:
                raise GameDataError(f"jobs.json: thành phố không có '{job.building}'")
            if missing := [c for c in job.uniforms.values() if c not in self.wear]:
                raise GameDataError(f"jobs.json: đồng phục không có trong clothing.json: {missing}")
        tiles = walking_tiles(city, city.building_door(cfg.building))
        out: dict[str, float] = {}
        for name in cfg.destinations:
            door = city.building_door(name)
            at = door and tiles.get((int(door[0] // city.tile_size), int(door[1] // city.tile_size)))
            if at is None or at < cfg.min_tiles:
                raise GameDataError(f"jobs.json: không giao hàng tới '{name}' được (không có đường đi hoặc quá gần)")
            out[name] = at
        return out

    def _cross_check(self) -> None:
        """Kiểm tra tham chiếu chéo giữa các file."""
        self.delivery_tiles = self._delivery_tiles()
        if (self.world.map_id, self.home.map_id, self.city.map_id) != (HUB_MAP, HOME_MAP, CITY_MAP):
            raise GameDataError(f"map_id phải là '{HUB_MAP}' (world.json), '{HOME_MAP}' (home_island.json) và '{CITY_MAP}' (city.json)")
        names = [b["name"] for m in self.maps.values() for b in [*m.buildings, *m.towers]]
        if len(names) != len(set(names)):
            raise GameDataError("Tên tòa nhà không được trùng giữa các bản đồ")
        for st in self.travel.stations:
            if st.map not in TOWN_MAPS or self.maps[st.map].building_door(st.building) is None:
                raise GameDataError(f"travel.json: không có trạm '{st.building}' trên bản đồ '{st.map}'")
        stops = {st.map for st in self.travel.stations}
        if len(stops) != len(self.travel.stations) or any(len(set(i.between)) != 2 or set(i.between) - stops for i in self.travel.lines):
            raise GameDataError("travel.json: mỗi bản đồ một trạm, tuyến nào cũng phải nối hai trạm khác nhau")
        if any(m != HUB_MAP and not any(HUB_MAP in i.between for i in self.travel.lines_from(m)) for m in stops):
            raise GameDataError("travel.json: trạm nào cũng cần một tuyến về Sảnh chính để không ai bị kẹt")
        if set(self.travel.teleport.prices) != {m for m in self.maps if not self.zones.is_sea(m)} or self.travel.teleport.prices[HOME_MAP]:
            raise GameDataError("travel.json: teleport.prices cần đủ các bản đồ, về nhà phải miễn phí")
        for m in self.maps.values():
            for label, p in (("spawn", m.spawn), ("arrival", m.arrival), ("center", m.center)):
                if not m.is_walkable(p.x, p.y):
                    raise GameDataError(f"{m.map_id}: điểm {label} nằm trên ô không đi được")
            if not m.docks and m in (self.world, self.home):
                raise GameDataError(f"{m.map_id}: cần ít nhất một bến thuyền (docks)")
            for d in m.docks:
                if d.to not in self.maps or d.to == m.map_id:
                    raise GameDataError(f"{m.map_id}: bến {d.id} đi tới bản đồ không hợp lệ '{d.to}'")
        if self.home.home_lot is None:
            raise GameDataError("home_island.json thiếu home_lot (lô nhà riêng)")
        if self.housing.rules.starting_template not in {t.id for t in self.housing.templates}:
            raise GameDataError("housing.rules.starting_template không có trong templates")
        from app.services.house_rules import LayoutError, Spec, plan_of, validate_layout  # house_rules import ngược lại file này

        try:
            for t in self.housing.templates:
                for i in range(len(t.floors)):
                    plan_of(t, i, self.housing.rules.wall_rows)
        except ValueError as exc:
            raise GameDataError(f"house_templates.json: {exc}") from exc
        try:
            validate_layout([Spec(key=i, **f.model_dump()) for i, f in enumerate(self.housing.starting_furniture)],
                            self.housing.template(self.housing.rules.starting_template),
                            self.furniture.by_id(), self.housing.rules.wall_rows)
        except LayoutError as exc:
            raise GameDataError(f"housing.starting_furniture: món #{exc.key}: {exc.message}") from exc
        for code in self.character.starting_items:
            if code not in self.items:
                raise GameDataError(f"starting_items có vật phẩm không tồn tại: {code}")
        if self.character.starting_rod_level > len(self.fish.rods):
            raise GameDataError("starting_rod_level vượt số cấp cần câu")
        for shop in self.shops.shops:
            if not any(m.building_door(shop.building) for m in self.maps.values()):
                raise GameDataError(f"Cửa hàng {shop.id}: không có tòa nhà '{shop.building}' trên bản đồ nào")
            for e in shop.catalog:
                if e.code.startswith(("rod:", "tackle:")):
                    if not shop.sells_rods or self.gear_of(e.code) is None:
                        raise GameDataError(f"Cửa hàng {shop.id}: không có món '{e.code}' hoặc tiệm không bán đồ câu")
                    continue
                item = self.items.get(e.code)
                if item is None and e.code not in self.wear:
                    raise GameDataError(f"Cửa hàng {shop.id}: không có món '{e.code}'")
                if e.price is None and (item is None or item.buy_price is None):
                    raise GameDataError(f"Cửa hàng {shop.id}: món '{e.code}' thiếu giá")
        self._check_zones()
        self._check_angling()
        for town in (HUB_MAP, CITY_MAP, HARBOR_MAP):
            if not any(s.sells_medicine and self.shop_map(s) == town for s in self.shops.shops):
                raise GameDataError(f"shops.json: bản đồ '{town}' cần một tiệm bán thuốc (sells_medicine)")
        illness_ids = {i.id for i in self.illnesses.illnesses}
        for m in self.medicines.medicines:
            if set(m.treats) - illness_ids:
                raise GameDataError(f"Thuốc {m.id}: chữa bệnh chưa định nghĩa {sorted(set(m.treats) - illness_ids)}")
        for loc_id, loc in self.fish.locations.items():
            for t in loc.tiles:
                if t not in self.world.tiles:
                    raise GameDataError(f"Địa điểm câu {loc_id}: ô '{t}' không có trong world.json")
        if not any("F" in row for row in self.home.rows):
            raise GameDataError("home_island.json chưa có ô ruộng 'F'")
        if bad := {s.crop for s in self.garden.seeds} ^ set(self.crops.crop_by_id()):
            raise GameDataError(f"garden.json → seeds thiếu hoặc thừa cây: {sorted(bad)}")
        for bed in self.garden.beds:
            if any(self.home.tile_char(tx, bed.row) != "F" for tx in range(bed.from_, bed.to + 1)):
                raise GameDataError(f"garden.json → {bed.id}: có ô không phải đất ruộng trong home_island.json")
        kinds = {v.id for t in self.environment.weather.types for v in t.variants}
        rules = self.garden.mutations
        if bad := {w for m in rules.weather for w in m.weather} | set(rules.rainbow_weather.weather) | set(self.garden.weather_growth):
            if bad := bad - kinds:
                raise GameDataError(f"garden.json: không có kiểu thời tiết {sorted(bad)}")
        # NPC chỉ đi trên ô đi được (lấy mẫu dọc từng đoạn đường)
        s = self.world.tile_size
        for npc in self.npcs.npcs:
            ground = self.maps.get(npc.map)
            if ground is None:
                raise GameDataError(f"NPC {npc.id}: không có bản đồ '{npc.map}'")
            pts = [*npc.path, npc.path[0]]
            for (ax, ay), (bx, by) in zip(pts, pts[1:]):
                steps = max(abs(bx - ax), abs(by - ay)) * 4 or 1
                for i in range(steps + 1):
                    x = (ax + (bx - ax) * i / steps) * s + s / 2
                    y = (ay + (by - ay) * i / steps) * s + s / 2
                    if not ground.is_walkable(x, y):
                        raise GameDataError(f"NPC {npc.id}: đường đi đi qua ô không đi được gần ({x:.0f}, {y:.0f})")
        if self.city.building_door(self.city_life.tower.building) is None:
            raise GameDataError(f"city_life.json: không có tòa tháp '{self.city_life.tower.building}'")
        for w in self.city_life.walkers:
            for px, py in ((p[0] * s + s / 2, p[1] * s + s / 2) for p in w.path):
                if not self.city.is_walkable(px, py):
                    raise GameDataError(f"city_life.json: người đi đường {w.id} bước vào ô không đi được ({px:.0f}, {py:.0f})")
        npc_ids = set(self.npcs.by_id())
        for q in self.quests.quests:
            if q.npc not in npc_ids:
                raise GameDataError(f"Nhiệm vụ {q.id}: NPC '{q.npc}' không tồn tại")
            for code in q.reward.items:
                if code not in self.items:
                    raise GameDataError(f"Nhiệm vụ {q.id}: phần thưởng có vật phẩm không tồn tại {code}")

    def _check_zones(self) -> None:
        """Khu câu cá mới: mỗi khu có bản đồ, điểm câu nằm dưới nước, bến ra khơi và cửa thuê thuyền có thật."""
        maps = {m.map_id: m for m in self.zone_maps}
        if set(maps) != {z.id for z in self.zones.zones}:
            raise GameDataError("zones.json và zone_maps.json phải khai báo cùng các khu")
        for m in maps.values():
            if bad := set(m.fish_locations.values()) - set(self.fish.locations):
                raise GameDataError(f"{m.map_id}: địa điểm câu chưa có trong fish.json: {sorted(bad)}")
        for spot in self.zones.fishing_spots:
            m = maps[spot.map]
            if self.fishing_location(m, m.tile_char(int(spot.x), int(spot.y))) is None:
                raise GameDataError(f"zones.json: điểm câu {spot.id} không nằm trên mặt nước")
        harbor, back = maps.get(self.sea.harbor_map), self.sea.return_point
        if harbor is None or harbor.building_door(self.sea.boat_house) is None or not harbor.is_walkable(back.x, back.y):
            raise GameDataError("sea.json: bến thuê thuyền hoặc điểm về bến không có trên bản đồ cảng")
        if missing := {v.id for t in self.environment.weather.types for v in t.variants} - set(self.sea.weather.variants):
            raise GameDataError(f"sea.json: weather.variants thiếu {sorted(missing)}")
        for z in self.zones.zones:
            if z.min_rod_level > len(self.fish.rods) or z.min_boat_tier > max(b.tier for b in self.sea.boats):
                raise GameDataError(f"zones.json: {z.id} đòi cần câu hoặc thuyền không tồn tại")

    def gear_of(self, code: str) -> RodDef | TackleDef | None:
        """Cần hoặc phụ kiện theo mã trên kệ: rod:3, tackle:line_1. Cần chỉ chế tạo thì không bán."""
        kind, _, key = code.partition(":")
        if kind == "tackle":
            return self.fish.tackle_by_id().get(key)
        rod = next((r for r in self.fish.rods if str(r.level) == key), None) if kind == "rod" else None
        return rod if rod and rod.craft is None else None

    def _check_angling(self) -> None:
        """Phần thưởng, nguyên liệu, báu vật phải trỏ tới món có thật; cá nào cũng câu được ở mọi mùa."""
        known = set(self.items)
        for rod in self.fish.rods:
            if rod.craft and (set(rod.craft.items) - known or not any(s.id == rod.craft.shop for s in self.shops.shops)):
                raise GameDataError(f"rods.json: {rod.name} cần nguyên liệu hoặc tiệm không tồn tại")
        if bad := [f.id for f in self.fish.fish if f.drop and f.drop not in known]:
            raise GameDataError(f"fish.json: vật rơi kèm không tồn tại: {bad}")
        furniture = self.furniture.by_id()
        if bad := [i for t in self.fish.treasures for i in t.furniture if i not in furniture]:
            raise GameDataError(f"fish.json: nội thất vớt được không tồn tại: {bad}")
        areas = {a.id for a in self.fish.areas}
        for t in self.contests.themes:
            if set(t.areas) - areas or set(t.locations) - set(self.fish.locations):
                raise GameDataError(f"contests.json: chủ đề {t.id} có khu hoặc địa điểm lạ")
        if bad := {c for p in self.contests.prizes for c in p.items} - known:
            raise GameDataError(f"contests.json: phần thưởng không tồn tại: {sorted(bad)}")

    def fishing_location(self, world: WorldConfig, tile: str | None) -> str | None:
        """Địa điểm câu của một ô nước trên bản đồ này."""
        if world.fish_locations:
            return world.fish_locations.get(tile or "")
        return next((loc_id for loc_id, loc in self.fish.locations.items() if tile in loc.tiles), None)

    def public_payload(self) -> dict[str, Any]:
        """Số liệu client cần để hiển thị (không chứa tham số kiểm tra gian lận của server)."""
        movement = self.actions.movement
        return {
            "version": self.version,
            "character": self.raw["character"],
            "movement": {
                "speed_px_per_sec": movement.speed_px_per_sec,
                "autosave_interval_seconds": movement.autosave_interval_seconds,
                "autosave_min_distance_px": movement.autosave_min_distance_px,
            },
            "leveling": self.raw["leveling"],
            "skills": self.raw["skills"],
            "world": self.raw["world"],
            "home": self.raw["home_island"],
            "city": self.raw["city"],
            "travel": self.raw["travel"],
            # Giai đoạn 8A: đầm, cảng, các vùng biển
            "maps": {m["map_id"]: m for m in self.raw["zone_maps"]["maps"]},
            "zones": self.raw["zones"],
            "sea": self.raw["sea"],
            "environment": {"phases": self.raw["environment"]["phases"],
                            "seasons": [{"id": s.id, "name": s.name} for s in self.environment.seasons.order]},
            "fish": {
                "reach_px": self.fish.config.reach_px,
                "rarities": self.raw["fish"]["rarities"],
                "locations": {k: {"name": v.name, "tiles": v.tiles, "water": v.water, "depth": v.depth} for k, v in self.fish.locations.items()},
                "areas": self.raw["fish"]["areas"],
                "treasures": self.raw["fish"]["treasures"],
                "freshness": self.raw["fish"]["freshness"],
                "rods": self.raw["fish"]["rods"],
                "tackle": self.raw["fish"]["tackle"],
                "tackle_kinds": self.raw["rods"]["tackle_kinds"],
                "baits": self.raw["fish"]["baits"],
                "casting": self.raw["fish"]["casting"],
                "free_help": self.raw["fish"]["free_help"],
                "fish": self.raw["fish"]["fish"],
            },
            "city_life": self.raw["city_life"],
            "jobs": self.raw["jobs"],
            "pond": self.raw["pond"],
            "profile": self.raw["profile"],
            "crops": self.raw["crops"],
            "garden": {k: v for k, v in self.raw["garden"].items() if not k.startswith("_")},
            "shops": self.raw["shops"],
            "furniture": self.raw["furniture"],
            "housing": self.raw["housing"],
            "npcs": self.raw["npcs"],
            "medicines": self.raw["medicines"],
            "body": self.raw["climate"]["body"],
            "food": self.raw["vitals"]["food"],
            "quests": {"events": self.raw["quests"]["events"]},
            "achievements": self.raw["achievements"],
            "realtime": {
                "client_send_hz": self.realtime.websocket.client_send_hz,
                "interpolation_delay_ms": self.realtime.websocket.interpolation_delay_ms,
                "interest_radius_px": self.realtime.websocket.interest_radius_px,
                "chat": {
                    "max_length": self.realtime.chat.max_length,
                    "bubble_seconds": self.realtime.chat.bubble_seconds,
                    "history_size": self.realtime.chat.history_size,
                },
                "leaderboard": self.raw["realtime"]["leaderboard"]["kinds"],
            },
            "carry": {k: self.raw["items"][k] for k in ("stack_size", "load", "backpacks", "delivery")},
            "items": {code: item.model_dump() for code, item in self.items.items()},
        }


_lock = threading.Lock()
_instance: GameData | None = None


def get_game_data() -> GameData:
    """Trả về GameData dùng chung (nạp lười, an toàn đa luồng)."""
    global _instance
    if _instance is None:
        with _lock:
            if _instance is None:
                _instance = GameData(get_settings().data_dir)
    return _instance


def reload_game_data() -> GameData:
    """Nạp lại số liệu từ đĩa (dùng cho admin/test)."""
    global _instance
    with _lock:
        _instance = GameData(get_settings().data_dir)
    return _instance
