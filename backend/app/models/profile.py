"""Trang cá nhân: phần người chơi tự viết và tự trang trí. Thống kê, kỹ năng, thành tựu đọc từ bảng gốc, không chép lại."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, LargeBinary, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.services.clock import utcnow


class CharacterProfile(Base):
    """Chỉ có dòng khi người chơi đã bấm Lưu; chưa có thì dùng mặc định trong data/profile.json."""

    __tablename__ = "character_profiles"

    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), primary_key=True)
    status: Mapped[str] = mapped_column(String(80), nullable=False, default="")
    bio: Mapped[str] = mapped_column(String(300), nullable=False, default="")
    theme: Mapped[str] = mapped_column(String(16), nullable=False)
    pattern: Mapped[str] = mapped_column(String(16), nullable=False)
    # Mã món đang khoe, theo thứ tự: "ach:<id thành tựu>" hoặc "fish:<id cá>"
    showcase: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    # Phần không cho người khác xem: stats | skills | achievements
    hidden: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)


class CharacterAvatar(Base):
    """Ảnh đại diện người chơi tải lên. Địa chỉ ảnh là token (chép ở characters.avatar) để khỏi đọc cả ảnh khi không cần."""

    __tablename__ = "character_avatars"

    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), primary_key=True)
    token: Mapped[str] = mapped_column(String(32), nullable=False, unique=True, index=True)
    image: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)
