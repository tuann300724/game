"""Xác minh qua email lúc đăng ký và lúc đăng nhập trên thiết bị lạ.

Bật/tắt bằng EMAIL_VERIFICATION. Mọi con số (hạn của mã, số lần thử...) ở data/actions.json → email_verification.
"""
from __future__ import annotations

import hashlib
import hmac
import math
import secrets
from datetime import timedelta
from typing import Any

from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import EmailChallenge, TrustedDevice, User
from app.services import clock, mailer
from app.services.errors import GameError
from app.services.game_data import EmailVerificationRules, get_game_data
from app.services.rate_limit import rate_limiter
from app.services.security import hash_password

_RAW: dict[str, Any] = {"synchronize_session": False}


def _hash(*parts: str) -> str:
    return hmac.new(get_settings().secret_key.encode(), "|".join(parts).encode(), hashlib.sha256).hexdigest()


def _rules() -> EmailVerificationRules:
    return get_game_data().actions.email_verification


def mask(email: str) -> str:
    """be_meo@gmail.com → be•••@gmail.com, đủ để chủ nhận ra mà người khác không đọc được."""
    name, domain = email.split("@", 1)
    return f"{name[:2] if len(name) > 2 else name[:1]}•••@{domain}"


def view(ch: EmailChallenge) -> dict[str, Any]:
    now, rules = clock.utcnow(), _rules()
    wait = rules.resend_seconds - (now - ch.sent_at).total_seconds() if ch.sent_at else 0
    return {
        "id": ch.id,
        "purpose": ch.purpose,
        "needs_email": ch.email is None,
        "email_hint": mask(ch.email) if ch.email else None,
        "expires_in": max(0, math.ceil((ch.expires_at - now).total_seconds())),
        "resend_in": max(0, math.ceil(wait)),
        "can_resend": ch.sends < rules.max_sends,
    }


# ---------- Tạo và gửi ----------
def _create(db: Session, purpose: str, username: str, **fields: Any) -> EmailChallenge:
    now = clock.utcnow()
    # Dọn mã cũ, kể cả mật khẩu băm của người đăng ký dở
    db.execute(delete(EmailChallenge).where(EmailChallenge.expires_at < now), execution_options=_RAW)
    ch = EmailChallenge(id=secrets.token_urlsafe(32), purpose=purpose, username=username, attempts=0, sends=0,
                        expires_at=now + timedelta(minutes=_rules().code_minutes), **fields)
    db.add(ch)
    return ch


def _send(db: Session, ch: EmailChallenge) -> dict[str, Any]:
    """Gửi một mã mới (mã trước hết hiệu lực). Commit trước rồi mới gửi để không giữ khóa trong lúc chờ máy chủ mail."""
    rules, now = _rules(), clock.utcnow()
    email = ch.email or ""
    rate_limiter.hit("mail_to", email)
    # Email đã có chủ (không tính lúc đăng nhập bằng chính email của mình)
    owner = None if ch.purpose == "login" else db.scalar(select(User.username).where(User.email == email))
    code = f"{secrets.randbelow(10**6):06d}"
    ch.code_hash = None if owner else _hash(ch.id, code)
    ch.attempts, ch.sent_at, ch.sends = 0, now, ch.sends + 1
    ch.expires_at = now + timedelta(minutes=rules.code_minutes)
    db.commit()
    try:
        if owner:
            mailer.send_already_used(email, owner)
        else:
            mailer.send_code(email, code, ch.username, rules.code_minutes, ch.purpose)
    except GameError:
        ch.sent_at = None  # gửi hỏng thì cho bấm gửi lại ngay
        db.commit()
        raise
    return view(ch)


def start_register(db: Session, username: str, password: str, email: str | None) -> dict[str, Any]:
    if not email:
        raise GameError("EMAIL_REQUIRED", "Hãy nhập email để nhận mã xác minh.", 422)
    if db.scalar(select(User.id).where(User.username == username)) is not None:
        raise GameError("USERNAME_TAKEN", "Tên đăng nhập đã có người dùng.", 409)
    return _send(db, _create(db, "register", username, password_hash=hash_password(password), email=email))


def start_login(db: Session, user: User, device_token: str | None) -> dict[str, Any] | None:
    """None: thiết bị quen, cho vào luôn. Ngược lại trả về thông tin chờ nhập mã (hoặc chờ nhập email với tài khoản cũ)."""
    if user.email is None:
        ch = _create(db, "link", user.username, user_id=user.id)
        db.commit()
        return view(ch)
    if device_token and db.scalar(select(TrustedDevice.user_id).where(
            TrustedDevice.token_hash == _hash("device", device_token), TrustedDevice.user_id == user.id,
            TrustedDevice.expires_at > clock.utcnow())):
        return None
    return _send(db, _create(db, "login", user.username, user_id=user.id, email=user.email))


# ---------- Nhập mã ----------
def _get(db: Session, challenge_id: str) -> EmailChallenge:
    ch = db.get(EmailChallenge, challenge_id)
    if ch is None or ch.expires_at < clock.utcnow():
        raise GameError("CODE_EXPIRED", "Mã đã hết hạn. Quay lại và làm từ đầu nhé.", 410)
    return ch


def set_email(db: Session, challenge_id: str, email: str) -> dict[str, Any]:
    """Tài khoản cũ chưa có email: nhập email rồi nhận mã."""
    ch = _get(db, challenge_id)
    if ch.email is not None:
        raise GameError("CODE_SENT", "Mã đã được gửi rồi. Muốn đổi email thì quay lại đăng nhập từ đầu.", 409)
    ch.email = email
    return _send(db, ch)


def resend(db: Session, challenge_id: str) -> dict[str, Any]:
    ch = _get(db, challenge_id)
    if ch.email is None:
        raise GameError("EMAIL_REQUIRED", "Hãy nhập email để nhận mã xác minh.", 422)
    info = view(ch)
    if not info["can_resend"]:
        raise GameError("TOO_MANY_CODES", "Đã gửi quá nhiều mã. Quay lại và làm từ đầu nhé.", 429)
    if wait := info["resend_in"]:
        raise GameError("RATE_LIMITED", f"Đợi {wait} giây nữa rồi gửi lại nhé.", 429, details={"retry_after": wait})
    return _send(db, ch)


def confirm(db: Session, challenge_id: str, code: str) -> tuple[User, str | None]:
    """Kiểm tra mã. Đúng thì trả về tài khoản và khóa nhớ thiết bị; mỗi mã chỉ dùng được một lần."""
    ch, rules = _get(db, challenge_id), _rules()
    # Đếm lượt thử trước khi so mã, bằng một lệnh, để gửi dồn dập cũng không vượt được giới hạn
    counted = db.execute(update(EmailChallenge).where(EmailChallenge.id == ch.id, EmailChallenge.attempts < rules.max_attempts)
                         .values(attempts=EmailChallenge.attempts + 1), execution_options=_RAW).rowcount
    db.commit()
    if not counted:
        raise GameError("CODE_LOCKED", "Nhập sai quá nhiều lần. Bấm gửi lại mã mới nhé.", 429)
    db.refresh(ch)
    if not ch.code_hash or not hmac.compare_digest(ch.code_hash, _hash(ch.id, code)):
        left = max(0, rules.max_attempts - ch.attempts)
        raise GameError("CODE_WRONG", f"Mã chưa đúng. Còn {left} lần thử." if left else "Mã chưa đúng. Bấm gửi lại mã mới nhé.", 400,
                        details={"left": left})
    db.expunge(ch)
    if not db.execute(delete(EmailChallenge).where(EmailChallenge.id == ch.id), execution_options=_RAW).rowcount:
        raise GameError("CODE_EXPIRED", "Mã đã được dùng rồi. Quay lại và làm từ đầu nhé.", 410)

    if ch.purpose == "register":
        user = User(username=ch.username, password_hash=ch.password_hash, email=ch.email)
        db.add(user)
    else:
        user = db.get(User, ch.user_id)
        if user is None or not user.is_active:
            raise GameError("ACCOUNT_DISABLED", "Tài khoản đã bị khóa.", 403)
        if ch.purpose == "link":
            user.email = ch.email
    user.last_login_at = clock.utcnow()
    try:
        db.flush()
    except IntegrityError as exc:  # tên hoặc email vừa bị người khác lấy trong lúc chờ nhập mã
        db.rollback()
        raise GameError("USERNAME_TAKEN", "Tên đăng nhập hoặc email vừa có người dùng. Thử lại với tên khác nhé.", 409) from exc
    token = _trust(db, user)
    db.commit()
    return user, token


def _trust(db: Session, user: User) -> str | None:
    days, now = get_settings().trusted_device_days, clock.utcnow()
    db.execute(delete(TrustedDevice).where(TrustedDevice.expires_at < now), execution_options=_RAW)
    if days <= 0:
        return None
    token = secrets.token_urlsafe(32)
    db.add(TrustedDevice(token_hash=_hash("device", token), user_id=user.id, created_at=now, expires_at=now + timedelta(days=days)))
    return token


def forget_devices(db: Session, user_id: int) -> None:
    """Quên mọi thiết bị và mã đang chờ (chưa commit), dùng khi mật khẩu bị đặt lại."""
    for model in (TrustedDevice, EmailChallenge):
        db.execute(delete(model).where(model.user_id == user_id), execution_options=_RAW)
