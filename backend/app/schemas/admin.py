"""Schema cho API quản trị."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator


class BanRequest(BaseModel):
    banned: bool
    reason: str = Field(default="", max_length=200)


class AdminFlagRequest(BaseModel):
    is_admin: bool


class PasswordResetRequest(BaseModel):
    new_password: str = Field(min_length=8, max_length=72)


class CoinAdjustRequest(BaseModel):
    # Giới hạn mỗi lần chỉnh để tránh gõ nhầm thêm số 0
    delta: int = Field(ge=-1_000_000, le=1_000_000)
    reason: str = Field(min_length=3, max_length=200)


class ExpAdjustRequest(BaseModel):
    delta: int = Field(ge=-10_000_000, le=10_000_000)
    track: str = Field(default="total", max_length=32)  # "total" hoặc mã kỹ năng trong skills.json
    reason: str = Field(min_length=3, max_length=200)


class SetLevelRequest(BaseModel):
    level: int = Field(ge=1, le=1000)
    track: str = Field(default="total", max_length=32)
    reason: str = Field(min_length=3, max_length=200)


class GiftItem(BaseModel):
    kind: Literal["item", "furniture", "wear"]
    code: str = Field(min_length=1, max_length=64)
    qty: int = Field(default=1, ge=1, le=99)


class GiftRequest(BaseModel):
    message: str = Field(min_length=3, max_length=200)
    coins: int = Field(default=0, ge=0, le=1_000_000)
    items: list[GiftItem] = Field(default_factory=list, max_length=10)

    @model_validator(mode="after")
    def _not_empty(self) -> "GiftRequest":
        if not self.coins and not self.items:
            raise ValueError("Quà cần có xu hoặc ít nhất một món.")
        return self


class GiftManyRequest(GiftRequest):
    target: Literal["all", "online"]


class AnnouncementRequest(BaseModel):
    kind: Literal["info", "event", "update"] = "info"
    title: str = Field(min_length=3, max_length=80)
    body: str = Field(default="", max_length=1000)
    on_board: bool = True
    in_chat: bool = True
    days: int | None = Field(default=7, ge=1, le=365)  # trống = không hết hạn

    @field_validator("title")
    @classmethod
    def _title(cls, v: str) -> str:
        if len(v.strip()) < 3:
            raise ValueError("Tiêu đề cần ít nhất 3 ký tự.")
        return v.strip()

    @model_validator(mode="after")
    def _somewhere(self) -> "AnnouncementRequest":
        if not self.on_board and not self.in_chat:
            raise ValueError("Chọn ít nhất một nơi: bảng ở Sảnh hoặc khung chat.")
        return self


class DeleteUserRequest(BaseModel):
    confirm_username: str = Field(min_length=1, max_length=32)
