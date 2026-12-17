"""Schema cho trang cá nhân. Độ dài thật kiểm tra ở service (sau khi bỏ khoảng trắng thừa), ở đây chỉ chặn gói quá lớn."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class ProfileUpdate(BaseModel):
    status: str = Field(default="", max_length=400)
    bio: str = Field(default="", max_length=1000)
    theme: str = Field(min_length=1, max_length=16)
    pattern: str = Field(min_length=1, max_length=16)
    showcase: list[str] = Field(default_factory=list, max_length=20)
    hidden: list[Literal["stats", "skills", "achievements"]] = Field(default_factory=list, max_length=3)


class AvatarUpload(BaseModel):
    image: str = Field(min_length=8, max_length=120_000)  # JPEG dạng base64, tối đa 80 KB
