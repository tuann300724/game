"""Việc làm ở Thành phố Mây Xanh: từng lượt làm và số lượt đã xong của mỗi nghề."""
from __future__ import annotations

from datetime import date, datetime
from typing import Any

from sqlalchemy import JSON, CheckConstraint, Date, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.services.clock import utcnow


class JobShift(Base):
    """Một lượt làm. Ràng buộc duy nhất theo (ngày, số thứ tự) để không thể nhận quá số lượt một ngày."""

    __tablename__ = "job_shifts"
    __table_args__ = (
        UniqueConstraint("character_id", "job", "day", "turn", name="uq_job_shifts_turn"),
        CheckConstraint("pay >= 0", name="ck_job_shifts_pay"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), nullable=False)
    job: Mapped[str] = mapped_column(String(16), nullable=False)
    day: Mapped[date] = mapped_column(Date, nullable=False)
    turn: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(8), nullable=False, default="active")  # active | done | late | failed
    task: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    started_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    pay: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class JobProgress(Base):
    __tablename__ = "job_progress"

    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), primary_key=True)
    job: Mapped[str] = mapped_column(String(16), primary_key=True)
    completed: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
