"""Xác minh email: mã 6 số đang chờ nhập và các thiết bị đã tin cậy."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.services.clock import utcnow


class EmailChallenge(Base):
    """Một lần chờ nhập mã. Tài khoản mới chỉ được tạo khi nhập đúng, nên tên và mật khẩu (đã băm) nằm tạm ở đây."""

    __tablename__ = "email_challenges"

    id: Mapped[str] = mapped_column(String(48), primary_key=True)
    # register | login | link (tài khoản cũ chưa có email)
    purpose: Mapped[str] = mapped_column(String(12), nullable=False)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    username: Mapped[str] = mapped_column(String(32), nullable=False)
    password_hash: Mapped[str | None] = mapped_column(String(128), nullable=True)
    email: Mapped[str | None] = mapped_column(String(254), nullable=True)
    # Trống: chưa gửi mã, hoặc email đã thuộc người khác nên không mã nào đúng được
    code_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    sends: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, index=True)


class TrustedDevice(Base):
    """Trình duyệt đã nhập đúng mã: lần đăng nhập sau khỏi hỏi lại cho tới khi hết hạn. Chỉ lưu bản băm của khóa."""

    __tablename__ = "trusted_devices"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
