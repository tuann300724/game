"""Kho đồ ở nhà: tủ, kệ, hòm là nội thất đã đặt; mỗi món chứa một ngăn kho riêng."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.services.clock import utcnow


class StorageContainer(Base):
    """Ngăn kho gắn với một món nội thất đang đặt. Đổi bố cục thì gắn sang món cùng loại, đồ bên trong giữ nguyên."""

    __tablename__ = "storage_containers"
    __table_args__ = (UniqueConstraint("placed_id", name="uq_storage_containers_placed"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    house_id: Mapped[int] = mapped_column(ForeignKey("houses.id", ondelete="CASCADE"), nullable=False, index=True)
    placed_id: Mapped[int | None] = mapped_column(ForeignKey("placed_furniture.id", ondelete="SET NULL"), nullable=True)
    furniture_id: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class StorageItem(Base):
    __tablename__ = "storage_items"
    __table_args__ = (CheckConstraint("quantity > 0", name="ck_storage_items_quantity"),)

    container_id: Mapped[int] = mapped_column(ForeignKey("storage_containers.id", ondelete="CASCADE"), primary_key=True)
    item_code: Mapped[str] = mapped_column(String(64), primary_key=True)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
