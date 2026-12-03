"""Dependency dùng chung cho router: xác thực người dùng, rate limit."""
from __future__ import annotations

from collections.abc import Callable

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import User
from app.services.errors import GameError
from app.services.rate_limit import rate_limiter
from app.services.security import decode_token_claims

_bearer = HTTPBearer(auto_error=False)


def client_ip(request: Request) -> str:
    """IP client; chỉ đọc X-Forwarded-For khi đã cấu hình tin proxy."""
    if get_settings().trust_proxy_headers:
        forwarded = request.headers.get("x-forwarded-for")
        if forwarded:
            # Lấy phần tử CUỐI: do reverse proxy tin cậy nối thêm. Phần tử đầu do client tự gửi → giả mạo được.
            return forwarded.split(",")[-1].strip()
    return request.client.host if request.client else "unknown"


def get_current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: Session = Depends(get_db),
) -> User:
    if creds is None or creds.scheme.lower() != "bearer":
        raise GameError("NOT_AUTHENTICATED", "Bạn cần đăng nhập.", 401)
    user_id, version = decode_token_claims(creds.credentials)
    user = db.get(User, user_id)
    if user is None or not user.is_active:
        raise GameError("TOKEN_INVALID", "Tài khoản không tồn tại hoặc đã bị khóa.", 401)
    if version != user.token_version:
        raise GameError("TOKEN_REVOKED", "Phiên đăng nhập đã kết thúc, vui lòng đăng nhập lại.", 401)
    return user


def rate_limit_ip(rule_name: str) -> Callable[[Request], None]:
    """Rate limit theo IP (dùng cho các endpoint chưa đăng nhập)."""

    def _dep(request: Request) -> None:
        rate_limiter.hit(rule_name, client_ip(request))

    return _dep


def rate_limit_user(rule_name: str) -> Callable[[User], User]:
    """Rate limit theo tài khoản; trả về luôn user để router dùng."""

    def _dep(user: User = Depends(get_current_user)) -> User:
        rate_limiter.hit(rule_name, f"u{user.id}")
        return user

    return _dep
