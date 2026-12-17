"""Khuôn số liệu Giai đoạn 8B: độ khó, căng dây, độ tươi, báu vật (fish.json), phụ kiện (rods.json), giải đấu (contests.json)."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, model_validator

Water = Literal["fresh", "salt"]


class PityRules(BaseModel):
    """Câu mãi chưa gặp loài hiếm thì mỗi con cá cộng thêm step vào hệ số, tối đa max_mult; gặp rồi thì tính lại từ đầu."""

    step: float = Field(ge=0)
    max_mult: float = Field(ge=1)

    def mult(self, misses: int) -> float:
        return min(self.max_mult, 1 + self.step * max(0, misses))


class DifficultyRules(BaseModel):
    pivot: float  # độ khó làm mốc: minigame y như thông số của địa điểm
    speed_per_level: float = Field(ge=0)
    zone_per_level: float = Field(ge=0)
    gain_per_level: float = Field(ge=0, lt=0.12)  # cá khó thì thanh tiến độ đầy chậm hơn
    off_water_zone_mult: float = Field(gt=0, le=1)  # cần không hợp nước ngọt / mặn
    sense_start_bonus: float = Field(ge=0)  # độ nhạy 100% thì thanh tiến độ bắt đầu cao hơn từng này
    hint_from: float = Field(ge=0, le=1)  # độ nhạy từ mức này thì biết trước cá cỡ nào


class TensionRules(BaseModel):
    """Cá lớn so với lực kéo: giữ cần làm dây căng, nhả ra thì chùng; đầy thanh là đứt."""

    from_ratio: float = Field(gt=0)  # cân nặng / lực kéo từ mức này mới có thanh căng dây
    min_kg: float = Field(ge=0)
    hold_calm: float = Field(ge=0)
    hold_surge: float = Field(gt=0)
    release_drop: float = Field(gt=0)
    calm_seconds: tuple[float, float]
    surge_seconds: tuple[float, float]
    long_fight: float = Field(ge=0)  # cá càng nặng so với lực kéo thì giằng co càng lâu
    surge_gain_mult: float = Field(ge=0, le=1)
    surge_loss_mult: float = Field(ge=0, le=1)


class FreshTier(BaseModel):
    from_: float = Field(alias="from", ge=0, le=1)
    name: str
    price_mult: float = Field(gt=0)


class FreshnessRules(BaseModel):
    bag_minutes: float = Field(gt=0)
    ice_minutes: float = Field(gt=0)
    tiers: list[FreshTier] = Field(min_length=1)

    @model_validator(mode="after")
    def _check(self) -> "FreshnessRules":
        froms = [t.from_ for t in self.tiers]
        if froms[-1] != 0 or froms != sorted(froms, reverse=True):
            raise ValueError("freshness.tiers phải giảm dần và kết thúc ở 0")
        return self

    def tier(self, value: float) -> FreshTier:
        return next(t for t in self.tiers if value >= t.from_)


class FishArea(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]+$")
    name: str
    icon: str
    locations: list[str] = Field(min_length=1)


class TreasureDef(BaseModel):
    """Vật vớt được: coins = rương xu, item = vào túi, furniture = nội thất cổ về kho ở nhà."""

    id: str = Field(pattern=r"^[a-z0-9_]+$")
    name: str
    kind: Literal["coins", "item", "furniture"]
    weight: float = Field(ge=0)  # 0 = không vớt được, chỉ rơi ra từ cá
    water: list[Water] = Field(min_length=1)
    kg: float = Field(ge=0)
    price: int = Field(ge=0)
    color: str
    desc: str
    coins: tuple[int, int] | None = None
    furniture: list[str] = Field(default_factory=list)
    letters: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def _check(self) -> "TreasureDef":
        if (self.kind == "coins") != (self.coins is not None) or (self.kind == "furniture") != bool(self.furniture):
            raise ValueError(f"{self.id}: thiếu hoặc thừa coins/furniture so với kind")
        return self


# ---------- rods.json ----------
class RodCraft(BaseModel):
    shop: str
    coins: int = Field(ge=0)
    needs_rod: int = Field(ge=1)
    items: dict[str, int]


class TackleDef(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]{1,24}$")
    kind: Literal["line", "float", "net", "cooler"]
    level: int = Field(ge=1)
    name: str
    price: int = Field(ge=1)
    required_fishing_level: int = Field(ge=1)
    pull_mult: float = Field(default=1, ge=1)
    sense_add: float = Field(default=0, ge=0)
    loss_mult: float = Field(default=1, gt=0, le=1)
    fresh_mult: float = Field(default=1, ge=1)
    color: str
    desc: str


# ---------- contests.json ----------
class ContestTheme(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]{1,24}$")
    name: str
    desc: str
    icon: str
    areas: list[str]
    locations: list[str] = Field(default_factory=list)


class ContestPrize(BaseModel):
    rank: int = Field(ge=1)  # thưởng cho hạng từ sau giải trước tới hạng này
    coins: int = Field(ge=0)
    items: dict[str, int] = Field(default_factory=dict)


class ContestConfig(BaseModel):
    entry_fee: int = Field(ge=0)
    min_fishing_level: int = Field(ge=1)
    top_size: int = Field(ge=1, le=100)
    themes: list[ContestTheme] = Field(min_length=1)
    prizes: list[ContestPrize] = Field(min_length=1)

    @model_validator(mode="after")
    def _check(self) -> "ContestConfig":
        ranks = [p.rank for p in self.prizes]
        if ranks != sorted(set(ranks)):
            raise ValueError("prizes phải xếp theo rank tăng dần")
        return self

    def theme(self, theme_id: str) -> ContestTheme:
        return next((t for t in self.themes if t.id == theme_id), self.themes[0])

    def prize(self, rank: int) -> ContestPrize | None:
        return next((p for p in self.prizes if rank <= p.rank), None)
