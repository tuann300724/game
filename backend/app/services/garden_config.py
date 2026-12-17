"""Số liệu khu vườn (data/garden.json): quầy hạt giống, dụng cụ, luống mua thêm, đột biến."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

SEP = "__"  # crop_tomato__gold__starry: nông sản đột biến là vật phẩm riêng, giá khác
GEAR = "gear_"


def base_code(code: str) -> str:
    """Mã nông sản gốc: crop_tomato__gold → crop_tomato."""
    return code.split(SEP, 1)[0]


class Stall(BaseModel):
    name: str
    x: float
    y: float
    reach_px: float = Field(gt=0)


class Stocked(BaseModel):
    chance: float = Field(gt=0, le=1)
    stock: tuple[int, int]

    @model_validator(mode="after")
    def _range(self) -> "Stocked":
        if not 1 <= self.stock[0] <= self.stock[1]:
            raise ValueError("stock phải là [ít nhất, nhiều nhất]")
        return self


class SeedStock(Stocked):
    crop: str


class GearDef(Stocked):
    id: str = Field(pattern=r"^[a-z0-9_]+$")
    name: str
    kind: Literal["grow", "gold", "water", "luck"]
    price: int = Field(ge=1)
    min_farming_level: int = Field(ge=1)
    weight: float = Field(gt=0)
    color: str
    desc: str
    skip: float = Field(default=0, ge=0, le=1)  # grow: phần quãng đường được lớn thêm
    gold_chance: float = Field(default=0, ge=0, le=1)
    radius: int = Field(default=0, ge=0, le=4)  # water, luck: phủ các ô cách tối đa chừng này
    minutes: int = Field(default=0, ge=0)
    mult: float = Field(default=1, ge=1)

    @property
    def placed(self) -> bool:
        """Đặt xuống đất và chạy một lúc, khác với loại dùng là hết."""
        return self.kind in ("water", "luck")

    @model_validator(mode="after")
    def _effect(self) -> "GearDef":
        need = {"grow": self.skip, "gold": self.gold_chance, "water": self.minutes, "luck": self.minutes}[self.kind]
        if not need:
            raise ValueError(f"Dụng cụ {self.id} thiếu số liệu tác dụng")
        return self


class BedDef(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    name: str
    row: int
    from_: int = Field(alias="from")
    to: int
    price: int = Field(ge=0)
    min_farming_level: int = Field(ge=1)

    def has(self, tx: int, ty: int) -> bool:
        return ty == self.row and self.from_ <= tx <= self.to


class Mutation(BaseModel):
    id: str = Field(pattern=r"^[a-z]+$")
    name: str
    icon: str
    mult: float = Field(gt=1)
    chance: float = Field(gt=0, le=1)
    tint: str
    weather: list[str] = Field(default_factory=list)


class ColorWeather(BaseModel):
    weather: list[str]
    chance: float = Field(gt=0, le=1)
    color: str


class MutationRules(BaseModel):
    enabled: bool = True
    lookback_hours: float = Field(gt=0)  # đi vắng lâu hơn thì chỉ xét chừng này giờ cuối
    colors: list[Mutation] = Field(min_length=1)
    weather: list[Mutation] = Field(min_length=1)
    rainbow_weather: ColorWeather

    @model_validator(mode="after")
    def _check(self) -> "MutationRules":
        ids = [m.id for m in (*self.colors, *self.weather)]
        if len(set(ids)) != len(ids):
            raise ValueError("Trùng id đột biến")
        if self.rainbow_weather.color not in {m.id for m in self.colors}:
            raise ValueError("rainbow_weather.color phải có trong colors")
        return self

    def by_id(self) -> dict[str, Mutation]:
        return {m.id: m for m in (*self.colors, *self.weather)}

    def price_mult(self, color: str | None, weather: str | None) -> float:
        """Hai đột biến cộng dồn phần tăng thêm, không nhân với nhau để giá khỏi vọt."""
        ids = self.by_id()
        return 1 + sum(ids[m].mult - 1 for m in (color, weather) if m)

    def combos(self) -> list[tuple[str | None, str | None]]:
        """Mọi cặp (màu, thời tiết) trừ cây thường."""
        return [(c, w) for c in (None, *(m.id for m in self.colors)) for w in (None, *(m.id for m in self.weather)) if c or w]

    def suffix(self, color: str | None, weather: str | None) -> str:
        return "".join(f"{SEP}{m}" for m in (color, weather) if m)

    def label(self, color: str | None, weather: str | None) -> str:
        ids = self.by_id()
        return " ".join(ids[m].name for m in (color, weather) if m)


class SizeTier(BaseModel):
    id: str = Field(pattern=r"^[a-z]+$")
    name: str
    from_: float = Field(alias="from", gt=1)
    price: float = Field(gt=1)
    weight: float = Field(ge=1)


class SizeRules(BaseModel):
    """Trái chín để trên cây tiếp tục to dần rồi dừng ở giới hạn riêng của từng cây."""

    max_scale: tuple[float, float]
    grow_mult: float = Field(gt=0)  # tới cỡ to nhất mất grow_minutes × số này...
    minutes: tuple[float, float]  # ...nhưng không ngắn/dài hơn khoảng này
    tiers: list[SizeTier] = Field(min_length=1)

    @model_validator(mode="after")
    def _check(self) -> "SizeRules":
        marks = [t.from_ for t in self.tiers]
        if marks != sorted(marks) or marks[-1] > self.max_scale[0] or self.max_scale[0] > self.max_scale[1]:
            raise ValueError("size: tiers phải tăng dần và cây nào cũng tới được cỡ cuối")
        return self

    def full_minutes(self, grow_minutes: float) -> float:
        return min(self.minutes[1], max(self.minutes[0], grow_minutes * self.grow_mult))

    def tier(self, scale: float) -> SizeTier | None:
        return next((t for t in reversed(self.tiers) if scale >= t.from_ - 1e-9), None)


class GardenConfig(BaseModel):
    size: SizeRules
    stall: Stall
    restock_minutes: int = Field(ge=1)
    seeds: list[SeedStock] = Field(min_length=1)
    gear: list[GearDef] = Field(min_length=1)
    beds: list[BedDef]
    weather_growth: dict[str, float]
    mutations: MutationRules

    def gear_by_id(self) -> dict[str, GearDef]:
        return {g.id: g for g in self.gear}

    def bed_at(self, tx: int, ty: int) -> int | None:
        """Ô thuộc luống mua thêm thứ mấy (từ 0), None nếu là đất có sẵn."""
        return next((i for i, b in enumerate(self.beds) if b.has(tx, ty)), None)
