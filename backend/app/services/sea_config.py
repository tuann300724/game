"""Khuôn số liệu của khu câu cá mới và chuyến ra khơi: data/zones.json, data/sea.json (Giai đoạn 8A)."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, model_validator

Hours = list[tuple[float, float]]


# ---------- zones.json ----------
class ZoneDef(BaseModel):
    """Một khu vực. kind land: đi bộ tới bằng vé; sea: chỉ tới được bằng thuyền."""

    id: str = Field(pattern=r"^[a-z0-9_]{1,16}$")  # cũng là map_id và tên địa điểm câu trên biển
    kind: Literal["land", "sea"]
    name: str
    desc: str
    fog_hours: Hours = Field(default_factory=list)  # giờ có sương kể cả khi trời không báo sương mù
    fog_level: float = Field(default=0, ge=0, le=1)  # độ dày sương, client vẽ
    ambience: list[str] = Field(default_factory=list)
    # Chỉ dùng cho vùng biển
    fishing_level: int = Field(default=1, ge=1)
    min_rod_level: int = Field(default=1, ge=1)
    min_boat_tier: int = Field(default=1, ge=1)
    unlock_price: int = Field(default=0, ge=0)  # giấy phép mua một lần; 0 = ai cũng vào được
    minutes: float = Field(default=10, gt=0)  # thời lượng một chuyến
    stamina: float = Field(default=0, ge=0)  # thể lực tốn lúc nhổ neo
    sway: float = Field(default=1, ge=0)
    chart: tuple[float, float] = (50, 50)  # vị trí trên hải đồ (%)


class FishingSpot(BaseModel):
    """Điểm câu có đàn cá: cắn nhanh và dễ gặp cá hiếm hơn cho tới khi vơi (mỗi người chơi tính riêng)."""

    id: str = Field(pattern=r"^[a-z0-9_]{1,24}$")
    map: str
    name: str
    x: float
    y: float
    radius: float = Field(gt=0)
    stock: int = Field(ge=1)
    regen_minutes: float = Field(gt=0)
    bite_faster: float = Field(ge=0, lt=1)
    rare_mult: float = Field(ge=1)


class ZonesConfig(BaseModel):
    fog_zone_mult: float = Field(gt=0, le=1)  # sương mù thu nhỏ vùng xanh của minigame
    zones: list[ZoneDef] = Field(min_length=1)
    fishing_spots: list[FishingSpot]

    @model_validator(mode="after")
    def _check(self) -> "ZonesConfig":
        for label, ids in (("khu vực", [z.id for z in self.zones]), ("điểm câu", [s.id for s in self.fishing_spots])):
            if len(ids) != len(set(ids)):
                raise ValueError(f"Trùng id {label}")
        if bad := {s.map for s in self.fishing_spots} - {z.id for z in self.zones}:
            raise ValueError(f"Điểm câu nằm ở khu chưa khai báo: {sorted(bad)}")
        return self

    def get(self, zone_id: str) -> ZoneDef | None:
        return next((z for z in self.zones if z.id == zone_id), None)

    def is_sea(self, map_id: str) -> bool:
        return any(z.id == map_id and z.kind == "sea" for z in self.zones)

    def spot_at(self, map_id: str, tx: float, ty: float) -> FishingSpot | None:
        """Điểm câu chứa tọa độ (tính bằng ô)."""
        hits = [(((s.x + 0.5 - tx) ** 2 + (s.y + 0.5 - ty) ** 2) ** 0.5 / s.radius, s) for s in self.fishing_spots if s.map == map_id]
        near = min(hits, key=lambda h: h[0], default=None)
        return near[1] if near and near[0] <= 1 else None


# ---------- sea.json ----------
class BoatDef(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]{1,16}$")
    tier: int = Field(ge=1)
    name: str
    desc: str
    rent: int = Field(ge=0)
    price: int = Field(ge=1)
    fuel: int = Field(ge=0)  # tiền dầu mỗi chuyến khi đi bằng thuyền của mình
    fishing_level: int = Field(ge=1)
    speed_mult: float = Field(gt=0, le=1)  # so với tốc độ đi bộ, nên luật chống gian lận dùng chung được
    sway_mult: float = Field(ge=0)
    spray_mult: float = Field(ge=0)
    max_wave: int = Field(ge=0)
    cargo_kg: float = Field(gt=0)


class IceBox(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]{1,16}$")
    name: str
    price: int = Field(ge=0)
    hold_kg: float = Field(ge=0)
    weight_kg: float = Field(ge=0)


class SeaState(BaseModel):
    id: str
    name: str
    icon: str
    wave: int = Field(ge=0)
    can_sail: bool
    sway: float = Field(ge=0)  # điểm say sóng mỗi phút
    spray: float = Field(ge=0)  # độ ướt do sóng tạt mỗi phút, áo mưa chống được
    zone_mult: float = Field(gt=0, le=1)


class SeaWeather(BaseModel):
    storm_grace_seconds: float = Field(ge=0)
    block_before_minutes: float = Field(ge=0)
    warn_before_minutes: float = Field(ge=0)
    states: list[SeaState] = Field(min_length=1)
    variants: dict[str, str]  # kiểu thời tiết trong environment.json → trạng thái biển

    @model_validator(mode="after")
    def _check(self) -> "SeaWeather":
        if bad := set(self.variants.values()) - {s.id for s in self.states}:
            raise ValueError(f"variants trỏ tới trạng thái biển chưa có: {sorted(bad)}")
        return self

    def state_of(self, variant: str) -> SeaState:
        return next(s for s in self.states if s.id == self.variants[variant])


class SeasickRules(BaseModel):
    sick_above: float = Field(gt=0, le=100)
    recover_per_minute: float = Field(gt=0)
    stamina_per_minute: float = Field(ge=0)


class SeaPoint(BaseModel):
    x: float
    y: float


class SeaConfig(BaseModel):
    harbor_map: str
    boat_house: str
    boarding_reach_px: float = Field(gt=0)
    return_point: SeaPoint
    min_stamina_left: float = Field(ge=0)
    boats: list[BoatDef] = Field(min_length=1)
    ice_boxes: list[IceBox] = Field(min_length=1)
    weather: SeaWeather
    seasick: SeasickRules

    def boat(self, boat_id: str) -> BoatDef | None:
        return next((b for b in self.boats if b.id == boat_id), None)

    def ice_box(self, box_id: str) -> IceBox | None:
        return next((b for b in self.ice_boxes if b.id == box_id), None)
