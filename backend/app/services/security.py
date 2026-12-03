"""Băm mật khẩu bằng bcrypt và tạo/kiểm tra JWT."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import bcrypt
import jwt

from app.config import get_settings
from app.services.errors import GameError

# bcrypt chỉ dùng 72 byte đầu của mật khẩu — giới hạn độ dài để tránh hiểu lầm
BCRYPT_MAX_BYTES = 72


def hash_password(password: str) -> str:
    raw = password.encode("utf-8")
    if len(raw) > BCRYPT_MAX_BYTES:
        raise GameError("PASSWORD_TOO_LONG", "Mật khẩu quá dài (tối đa 72 byte).", 422)
    return bcrypt.hashpw(raw, bcrypt.gensalt(rounds=12)).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    raw = password.encode("utf-8")
    if len(raw) > BCRYPT_MAX_BYTES:
        return False
    try:
        return bcrypt.checkpw(raw, password_hash.encode("utf-8"))
    except ValueError:
        # Hash trong DB hỏng/không đúng định dạng
        return False


def create_access_token(user_id: int, token_version: int = 0) -> tuple[str, int]:
    """Tạo JWT cho user (kèm token_version để thu hồi được). Trả về (token, số giây hết hạn)."""
    settings = get_settings()
    expires_in = settings.access_token_expire_minutes * 60
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "iat": now,
        "exp": now + timedelta(seconds=expires_in),
        "typ": "access",
        "ver": token_version,
    }
    token = jwt.encode(payload, settings.secret_key, algorithm=settings.jwt_algorithm)
    return token, expires_in


def decode_access_token(token: str) -> int:
    """Giải mã JWT và trả về user_id. Ném GameError 401 nếu token không hợp lệ."""
    return decode_token_claims(token)[0]


def decode_token_claims(token: str) -> tuple[int, int]:
    """Giải mã JWT → (user_id, token_version). Ném GameError 401 nếu token không hợp lệ."""
    settings = get_settings()
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[settings.jwt_algorithm])
    except jwt.ExpiredSignatureError as exc:
        raise GameError("TOKEN_EXPIRED", "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.", 401) from exc
    except jwt.PyJWTError as exc:
        raise GameError("TOKEN_INVALID", "Phiên đăng nhập không hợp lệ.", 401) from exc
    if payload.get("typ") != "access":
        raise GameError("TOKEN_INVALID", "Phiên đăng nhập không hợp lệ.", 401)
    try:
        return int(payload["sub"]), int(payload.get("ver", 0))
    except (KeyError, TypeError, ValueError) as exc:
        raise GameError("TOKEN_INVALID", "Phiên đăng nhập không hợp lệ.", 401) from exc
