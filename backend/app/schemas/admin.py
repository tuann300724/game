"""Schema cho API quản trị."""
from __future__ import annotations

from pydantic import BaseModel, Field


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
    reason: str = Field(min_length=3, max_length=200)


class SetLevelRequest(BaseModel):
    level: int = Field(ge=1, le=1000)
    reason: str = Field(min_length=3, max_length=200)


class DeleteUserRequest(BaseModel):
    confirm_username: str = Field(min_length=1, max_length=32)
