"""Nhiệm vụ hằng ngày, tiến trình hoạt động tích lũy, thành tựu."""
from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import BigInteger, Date, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.services.clock import utcnow


class Quest(Base):
    """Một nhiệm vụ NPC giao cho nhân vật trong một ngày (theo day_key). Hết ngày là hết hạn.

    status: offered (NPC đang mời) → accepted → completed → claimed
    """

    __tablename__ = "quests"
    __table_args__ = (
        UniqueConstraint("character_id", "quest_def_id", "day", name="uq_quest_per_day"),
        Index("ix_quests_character_day", "character_id", "day"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), nullable=False)
    quest_def_id: Mapped[str] = mapped_column(String(64), nullable=False)
    npc_id: Mapped[str] = mapped_column(String(64), nullable=False)
    day: Mapped[date] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="offered")
    progress: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    target: Mapped[int] = mapped_column(Integer, nullable=False)
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    claimed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class QuestProgress(Base):
    """Bộ đếm hoạt động tích lũy của nhân vật (cá đã câu, nông sản đã thu, xu đã kiếm...).

    Là nguồn để mở khóa thành tựu; kiểu "max" (vd. beauty_max) lưu giá trị lớn nhất từng đạt.
    """

    __tablename__ = "quest_progress"

    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), primary_key=True)
    stat_key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)


class Achievement(Base):
    """Thành tựu đã mở khóa (mỗi thành tựu một lần duy nhất nhờ khóa chính kép)."""

    __tablename__ = "achievements"

    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), primary_key=True)
    achievement_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    unlocked_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
