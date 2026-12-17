"""Model tài khoản người dùng."""
from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import Boolean, DateTime, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.services.clock import utcnow

if TYPE_CHECKING:
    from app.models.character import Character


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # Luôn lưu chữ thường để đảm bảo duy nhất không phân biệt hoa/thường
    username: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(128), nullable=False)
    # Email đã xác minh, chữ thường. Trống: tài khoản tạo trước khi có xác minh email
    email: Mapped[str | None] = mapped_column(String(254), unique=True, index=True, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Quản trị viên: vào được trang /admin và các API /api/v1/admin/*
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0", nullable=False)
    # Tăng lên khi đăng xuất/đổi mật khẩu → mọi JWT cũ (mang "ver" cũ) mất hiệu lực
    token_version: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    character: Mapped[Character | None] = relationship(
        back_populates="user", uselist=False, cascade="all, delete-orphan"
    )
