"""Khu câu cá mới (Giai đoạn 8A): khu đã mở, thuyền, chuyến ra khơi, đàn cá ở từng điểm câu."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, Boolean, CheckConstraint, DateTime, Float, ForeignKey, Index, Integer, String, text
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.services.clock import utcnow


class ZoneUnlock(Base):
    """Vùng biển đã mua giấy phép. Danh sách khu và điều kiện nằm ở data/zones.json; khu miễn phí không cần dòng ở đây."""

    __tablename__ = "zone_unlocks"

    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), primary_key=True)
    zone_id: Mapped[str] = mapped_column(String(16), primary_key=True)
    unlocked_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class Boat(Base):
    """Thuyền đã mua (data/sea.json → boats). Tiền dầu trả theo chuyến nên không lưu mức nhiên liệu."""

    __tablename__ = "boats"

    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), primary_key=True)
    boat_id: Mapped[str] = mapped_column(String(16), primary_key=True)
    bought_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class BoatTrip(Base):
    """Một chuyến ra khơi. Cá câu được nằm trong hold (thùng đá) cho tới khi về bến nhận."""

    __tablename__ = "boat_trips"
    __table_args__ = (
        CheckConstraint("cost >= 0", name="ck_boat_trips_cost"),
        # Mỗi người chỉ có một chuyến đang đi
        Index("uq_boat_trips_active", "character_id", unique=True, sqlite_where=text("status = 'active'"),
              postgresql_where=text("status = 'active'")),
        Index("ix_boat_trips_character", "character_id", "status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), nullable=False)
    zone_id: Mapped[str] = mapped_column(String(16), nullable=False)
    boat_id: Mapped[str] = mapped_column(String(16), nullable=False)
    rented: Mapped[bool] = mapped_column(Boolean, nullable=False)
    ice_box: Mapped[str] = mapped_column(String(16), nullable=False)
    cost: Mapped[int] = mapped_column(Integer, nullable=False)
    # active -> returned | time_up | storm | fainted
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="active")
    started_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    ends_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Chỗ thả neo; trống = thuyền đang chạy
    anchor_x: Mapped[float | None] = mapped_column(Float, nullable=True)
    anchor_y: Mapped[float | None] = mapped_column(Float, nullable=True)
    hold: Mapped[dict[str, int]] = mapped_column(JSON, nullable=False, default=dict)


class SpotStock(Base):
    """Đàn cá còn lại ở một điểm câu, tính riêng cho từng người. Không có dòng = đàn còn nguyên."""

    __tablename__ = "fishing_spots"
    __table_args__ = (CheckConstraint("stock >= 0", name="ck_fishing_spots_stock"),)

    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), primary_key=True)
    spot_id: Mapped[str] = mapped_column(String(24), primary_key=True)
    stock: Mapped[int] = mapped_column(Integer, nullable=False)
    caught: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
