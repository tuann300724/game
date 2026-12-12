"""Cá nuôi trong ao ở đảo nhà."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, Float, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.services.clock import utcnow


class PondFish(Base):
    """Một con cá trong ao. Cá chỉ lớn trong lúc no, nên lưu số giờ no đã cộng dồn tới lần cho ăn gần nhất."""

    __tablename__ = "pond_fish"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), nullable=False, index=True)
    fish_id: Mapped[str] = mapped_column(String(64), nullable=False)
    nickname: Mapped[str | None] = mapped_column(String(32), nullable=True)
    grown_hours: Mapped[float] = mapped_column(Float, nullable=False, default=0)
    fed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    released_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
