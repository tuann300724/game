"""Giai đoạn 8B: từng con cá đang giữ (cân nặng, độ tươi), phụ kiện câu, kỷ lục đảo và giải đấu tuần."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, Float, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.services.clock import utcnow


class FishCatch(Base):
    """Một con cá còn trong túi (bag) hoặc thùng đá trên thuyền (hold). Bán, cất kho hay thả ao thì xóa dòng.

    Túi vẫn đếm theo loại ở inventory_items; số dòng ở đây không bao giờ nhiều hơn số con. Con không có dòng là cá trữ kho.
    """

    __tablename__ = "fish_catches"
    __table_args__ = (
        CheckConstraint("kg > 0", name="ck_fish_catches_kg"),
        CheckConstraint("freshness >= 0 AND freshness <= 1", name="ck_fish_catches_freshness"),
        Index("ix_fish_catches_owner", "character_id", "place", "item_code"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), nullable=False)
    item_code: Mapped[str] = mapped_column(String(64), nullable=False)
    place: Mapped[str] = mapped_column(String(8), nullable=False)  # bag | hold
    length: Mapped[float] = mapped_column(Float, nullable=False)
    kg: Mapped[float] = mapped_column(Float, nullable=False)
    # Độ tươi tại fresh_at (1 = vừa câu); hiện tại tính theo thời gian đã trôi qua
    freshness: Mapped[float] = mapped_column(Float, nullable=False, default=1)
    fresh_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)
    caught_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)


class CharacterTackle(Base):
    """Dây, phao, lưới, thùng đá đã mua (data/rods.json → tackle). Món tốt nhất mỗi loại tự được dùng."""

    __tablename__ = "character_tackle"

    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), primary_key=True)
    tackle_id: Mapped[str] = mapped_column(String(24), primary_key=True)
    bought_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)


class FishingRecord(Base):
    """Kỷ lục toàn đảo của từng loài: con nặng nhất từng được câu."""

    __tablename__ = "fishing_records"

    fish_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), nullable=False, index=True)
    kg: Mapped[float] = mapped_column(Float, nullable=False)
    length: Mapped[float] = mapped_column(Float, nullable=False)
    caught_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)


class WeeklyContest(Base):
    """Giải đấu một tuần. week = số tuần tính từ thứ Hai đầu tiên của lịch; chủ đề chốt lúc mở giải."""

    __tablename__ = "weekly_contests"

    week: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    theme: Mapped[str] = mapped_column(String(24), nullable=False)
    starts_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    ends_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class ContestEntry(Base):
    __tablename__ = "contest_entries"
    __table_args__ = (Index("ix_contest_entries_rank", "week", "kg"),)

    week: Mapped[int] = mapped_column(ForeignKey("weekly_contests.week", ondelete="CASCADE"), primary_key=True)
    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), primary_key=True)
    joined_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)
    # Con nặng nhất tính từ lúc ghi danh; 0 = chưa câu được con nào
    kg: Mapped[float] = mapped_column(Float, nullable=False, default=0)
    fish_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    caught_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    rank: Mapped[int | None] = mapped_column(Integer, nullable=True)  # chốt khi trao giải
