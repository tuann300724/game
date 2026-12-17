"""Phiên câu cá và sổ sưu tầm cá."""
from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, BigInteger, CheckConstraint, DateTime, Float, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.services.clock import utcnow


class FishingSession(Base):
    """Một lần quăng cần. Server quyết định thời điểm cá cắn; loài cá chỉ được chọn khi kéo thành công."""

    __tablename__ = "fishing_sessions"
    __table_args__ = (UniqueConstraint("character_id", "request_id", name="uq_fishing_sessions_request"),)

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
    # Mã lần quăng do client đặt: mất mạng gửi lại cùng mã thì trả đúng phiên cũ, không trừ đồ lần nữa
    request_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    bait_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    power: Mapped[float | None] = mapped_column(Float, nullable=True)
    spot_x: Mapped[float | None] = mapped_column(Float, nullable=True)
    spot_y: Mapped[float | None] = mapped_column(Float, nullable=True)
    # Giai đoạn 8A: điểm câu có đàn cá lúc quăng, và hệ số thu nhỏ vùng xanh do sương mù / sóng
    fishing_spot: Mapped[str | None] = mapped_column(String(24), nullable=True)
    zone_mult: Mapped[float] = mapped_column(Float, nullable=False, default=1, server_default="1")
    # Giai đoạn 8B: {fish, length, kg} hoặc {treasure}, và params = thông số ván chơi. Chọn lúc quăng, không gửi cho client
    plan: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)


class CharacterRod(Base):
    """Cần câu đã sở hữu và độ bền còn lại (0 = gãy, phải sửa mới dùng được)."""

    __tablename__ = "character_rods"
    __table_args__ = (CheckConstraint("durability >= 0", name="ck_character_rods_durability"),)

    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), primary_key=True)
    rod_level: Mapped[int] = mapped_column(Integer, primary_key=True)
    durability: Mapped[int] = mapped_column(Integer, nullable=False)


class CollectionEntry(Base):
    """Sổ sưu tầm: mỗi loài cá đã câu được, số lần và kích thước kỷ lục."""

    __tablename__ = "collection_book"

    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), primary_key=True)
    fish_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    best_size: Mapped[float] = mapped_column(Float, nullable=False, default=0)
    best_kg: Mapped[float] = mapped_column(Float, nullable=False, default=0, server_default="0")
    first_caught_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    last_caught_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
