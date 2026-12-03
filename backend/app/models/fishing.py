"""Phiên câu cá và sổ sưu tầm cá."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import BigInteger, DateTime, Float, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.services.clock import utcnow


class FishingSession(Base):
    """Một lần quăng cần. Server quyết định thời điểm cá cắn; loài cá chỉ được chọn khi kéo thành công."""

    __tablename__ = "fishing_sessions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), nullable=False, index=True)
    location: Mapped[str] = mapped_column(String(16), nullable=False)
    rod_level: Mapped[int] = mapped_column(Integer, nullable=False)
    cast_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    bite_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    # Seed của minigame (0..2^32-1): server dùng để chạy lại ván chơi và tự kết luận thắng/thua
    seed: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    # active -> caught | escaped | expired | cancelled
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="active")
    result_fish_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class CollectionEntry(Base):
    """Sổ sưu tầm: mỗi loài cá đã câu được, số lần và kích thước kỷ lục."""

    __tablename__ = "collection_book"

    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), primary_key=True)
    fish_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    best_size: Mapped[float] = mapped_column(Float, nullable=False, default=0)
    first_caught_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    last_caught_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
