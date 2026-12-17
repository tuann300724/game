"""Schema cho đăng ký / đăng nhập."""
from __future__ import annotations

import re
from typing import Annotated

from pydantic import AfterValidator, BaseModel, Field, field_validator

_EMAIL = re.compile(r"[a-z0-9._%+-]{1,64}@(?:[a-z0-9-]{1,63}\.)+[a-z]{2,24}")


def _email(v: str) -> str:
    v = v.strip().lower()
    if len(v) > 254 or ".." in v or not _EMAIL.fullmatch(v):
        raise ValueError("Email chưa đúng, kiểm tra lại nhé.")
    return v


Email = Annotated[str, AfterValidator(_email)]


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
    email: Email | None = None  # bắt buộc khi bật xác minh email


class LoginRequest(Credentials):
    # Đăng nhập: vẫn chấp nhận mật khẩu cũ ngắn hơn (tạo trước khi đổi chính sách)
    password: str = Field(min_length=1, max_length=72)
    device_token: str | None = Field(default=None, max_length=64)  # khóa nhớ thiết bị của lần nhập mã trước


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
    device_token: str | None = None


class ChallengeOut(BaseModel):
    id: str
    purpose: str
    needs_email: bool
    email_hint: str | None
    expires_in: int
    resend_in: int
    can_resend: bool


class ChallengeResponse(BaseModel):
    """Chưa vào được ngay: còn phải nhập mã (hoặc nhập email trước đã)."""

    ok: bool = True
    challenge: ChallengeOut


class ChallengeRequest(BaseModel):
    challenge: str = Field(min_length=16, max_length=48)


class ChallengeEmailRequest(ChallengeRequest):
    email: Email


class VerifyRequest(ChallengeRequest):
    code: str = Field(pattern=r"^[0-9]{6}$")
