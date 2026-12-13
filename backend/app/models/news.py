"""Thông báo của quản trị viên và quà đang chờ người chơi nhận."""
from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, Boolean, CheckConstraint, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.services.clock import utcnow


class Announcement(Base):
    __tablename__ = "announcements"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)  # khóa của news_service.KINDS
    title: Mapped[str] = mapped_column(String(80), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False, default="")
    on_board: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)  # bảng thông báo ở Sảnh
    in_chat: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)  # khung chat
    author: Mapped[str] = mapped_column(String(32), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, index=True)  # trống = không hết hạn


class Gift(Base):
    """Một gói quà của một nhân vật. Nhận được phần nào thì trừ phần đó; hết sạch mới đặt claimed_at."""

    __tablename__ = "gifts"
    __table_args__ = (CheckConstraint("coins >= 0", name="ck_gifts_coins"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), nullable=False, index=True)
    message: Mapped[str] = mapped_column(String(200), nullable=False)
    coins: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    items: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)  # [{kind, code, qty}]
    author: Mapped[str] = mapped_column(String(32), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    claimed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
