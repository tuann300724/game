"""Nghiệp vụ tài khoản: đăng ký, đăng nhập."""
from __future__ import annotations

import math
import threading
from collections import deque

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import User
from app.services.clock import utcnow
from app.services.errors import GameError
from app.services.game_data import get_game_data
from app.services import rate_limit
from app.services.security import hash_password, verify_password

# Hash giả để so sánh khi username không tồn tại — giữ thời gian phản hồi đồng đều,
# tránh lộ thông tin username nào đã có qua thời gian xử lý.
_DUMMY_HASH = hash_password("khong-ton-tai-0000")


def register(db: Session, username: str, password: str) -> User:
    if db.scalar(select(User.id).where(User.username == username)) is not None:
        raise GameError("USERNAME_TAKEN", "Tên đăng nhập đã có người dùng.", 409)
    user = User(username=username, password_hash=hash_password(password), last_login_at=utcnow())
    db.add(user)
    try:
        db.commit()
    except IntegrityError as exc:
        # Hai request đăng ký cùng lúc cùng username
        db.rollback()
        raise GameError("USERNAME_TAKEN", "Tên đăng nhập đã có người dùng.", 409) from exc
    db.refresh(user)
    return user


class LoginGuard:
    """Chống dò mật khẩu theo TÀI KHOẢN (bổ sung cho rate limit theo IP):
    sai quá max_failures lần trong window_seconds thì khóa đăng nhập lock_seconds."""

    def __init__(self) -> None:
        self._fails: dict[str, deque[float]] = {}
        self._locked: dict[str, float] = {}
        self._lock = threading.Lock()

    def reset(self) -> None:
        with self._lock:
            self._fails.clear()
            self._locked.clear()

    def check(self, username: str) -> None:
        now = rate_limit._monotonic()
        with self._lock:
            until = self._locked.get(username, 0)
            if now < until:
                wait = math.ceil(until - now)
                raise GameError("LOGIN_LOCKED", f"Đăng nhập sai quá nhiều lần. Thử lại sau {wait} giây nhé.", 429,
                                details={"retry_after": wait}, headers={"Retry-After": str(wait)})

    def failed(self, username: str) -> None:
        cfg = get_game_data().actions.login_protection
        now = rate_limit._monotonic()
        with self._lock:
            q = self._fails.setdefault(username, deque())
            q.append(now)
            while q and now - q[0] > cfg.window_seconds:
                q.popleft()
            if len(q) >= cfg.max_failures:
                self._locked[username] = now + cfg.lock_seconds
                q.clear()
            if len(self._fails) > 50_000:  # chặn phình bộ nhớ khi bị dò hàng loạt tên
                self._fails = {k: v for k, v in self._fails.items() if v}

    def succeeded(self, username: str) -> None:
        with self._lock:
            self._fails.pop(username, None)


login_guard = LoginGuard()


def authenticate(db: Session, username: str, password: str) -> User:
    login_guard.check(username)
    user = db.scalar(select(User).where(User.username == username))
    if user is None:
        verify_password(password, _DUMMY_HASH)
        login_guard.failed(username)
        raise GameError("INVALID_CREDENTIALS", "Sai tên đăng nhập hoặc mật khẩu.", 401)
    if not verify_password(password, user.password_hash):
        login_guard.failed(username)
        raise GameError("INVALID_CREDENTIALS", "Sai tên đăng nhập hoặc mật khẩu.", 401)
    login_guard.succeeded(username)
    if not user.is_active:
        raise GameError("ACCOUNT_DISABLED", "Tài khoản đã bị khóa.", 403)
    user.last_login_at = utcnow()
    db.commit()
    return user


def logout_everywhere(db: Session, user: User) -> None:
    """Thu hồi mọi phiên: tăng token_version → mọi JWT đã cấp (mọi thiết bị) bị từ chối."""
    user.token_version += 1
    db.commit()
