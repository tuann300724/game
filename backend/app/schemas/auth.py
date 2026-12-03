"""Schema cho đăng ký / đăng nhập."""
from __future__ import annotations

from pydantic import BaseModel, Field, field_validator


class Credentials(BaseModel):
    username: str = Field(min_length=3, max_length=20, pattern=r"^[A-Za-z0-9_]+$",
                          description="3–20 ký tự: chữ không dấu, số, gạch dưới")
    password: str = Field(min_length=6, max_length=72)

    @field_validator("username")
    @classmethod
    def _normalize(cls, v: str) -> str:
        return v.lower()


class RegisterRequest(Credentials):
    # Tài khoản mới: mật khẩu tối thiểu 8 ký tự
    password: str = Field(min_length=8, max_length=72)


class LoginRequest(Credentials):
    # Đăng nhập: vẫn chấp nhận mật khẩu cũ ngắn hơn (tạo trước khi đổi chính sách)
    password: str = Field(min_length=1, max_length=72)


class UserOut(BaseModel):
    id: int
    username: str
    has_character: bool
    is_admin: bool = False


class TokenResponse(BaseModel):
    ok: bool = True
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserOut
