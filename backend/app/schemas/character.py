"""Schema cho nhân vật và vị trí."""
from __future__ import annotations

import math

from typing import Literal

from pydantic import BaseModel, Field, field_validator


class CharacterCreate(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    hair_color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    shirt_color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    gender: str = Field(default="neutral", min_length=1, max_length=16)
    body_type: str = Field(default="normal", min_length=1, max_length=16)
    hair_style: str = Field(default="classic", min_length=1, max_length=16)
    outfit: str = Field(default="tee", min_length=1, max_length=16)
    look: dict[str, str] = Field(default_factory=dict, max_length=12)


class AppearanceUpdate(BaseModel):
    hair_color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    shirt_color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    hair_style: str = Field(min_length=1, max_length=16)
    outfit: str = Field(min_length=1, max_length=16)
    # None = giữ nguyên phần khuôn mặt/quần/giày/phụ kiện đang có
    look: dict[str, str] | None = Field(default=None, max_length=12)


class SkillOut(BaseModel):
    name: str
    level: int
    exp: int
    exp_to_next: int


class CharacterOut(BaseModel):
    id: int
    name: str
    hair_color: str
    shirt_color: str
    gender: str
    body_type: str
    hair_style: str = "classic"
    outfit: str = "tee"
    look: dict[str, str] = Field(default_factory=dict)
    map_id: str
    x: float
    y: float
    coins: int
    level: int
    exp: int
    exp_to_next: int
    energy: int
    max_energy: int = 100
    # Giai đoạn 3
    rod_level: int
    rod_name: str
    skills: dict[str, SkillOut]


class CharacterResponse(BaseModel):
    ok: bool = True
    character: CharacterOut


class PositionUpdate(BaseModel):
    x: float
    y: float

    @field_validator("x", "y")
    @classmethod
    def _finite(cls, v: float) -> float:
        if not math.isfinite(v):
            raise ValueError("Tọa độ phải là số hữu hạn")
        return v


class PositionResult(BaseModel):
    ok: bool = True
    # accepted=False nghĩa là server từ chối vị trí mới; client phải đặt nhân vật về (x, y) trả về
    accepted: bool
    x: float
    y: float
    reason: str | None = None


class RestRequest(BaseModel):
    mode: Literal["sit", "sleep"] = "sit"


class EatRequest(BaseModel):
    item_code: str = Field(min_length=1, max_length=64)


class BuildingActionRequest(BaseModel):
    building_name: str = Field(min_length=1, max_length=64)
    action_id: str = Field(min_length=1, max_length=64)
    x: float
    y: float
