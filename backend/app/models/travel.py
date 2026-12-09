"""Vé xe buýt / tàu giữa làng và thành phố. Mỗi dòng cũng là nhật ký một chuyến đi."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.services.clock import utcnow


class TravelTicket(Base):
    __tablename__ = "travel_tickets"
    __table_args__ = (CheckConstraint("price >= 0", name="ck_travel_tickets_price"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), index=True, nullable=False)
    line: Mapped[str] = mapped_column(String(16), nullable=False)
    from_map: Mapped[str] = mapped_column(String(32), nullable=False)
    to_map: Mapped[str] = mapped_column(String(32), nullable=False)
    price: Mapped[int] = mapped_column(Integer, nullable=False)
    bought_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
