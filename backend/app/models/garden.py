"""Khu vườn: dụng cụ đang đặt trên đất và lượng đã mua ở quầy trong đợt hàng hiện tại."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class GardenDevice(Base):
    """Vòi phun, chong chóng... đang chạy. Tác dụng đã ghi vào từng ô lúc đặt; dòng này để vẽ và cho cây gieo sau."""

    __tablename__ = "garden_devices"

    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), primary_key=True)
    tile_x: Mapped[int] = mapped_column(Integer, primary_key=True)
    tile_y: Mapped[int] = mapped_column(Integer, primary_key=True)
    gear_id: Mapped[str] = mapped_column(String(32), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class GardenPurchase(Base):
    """Mỗi người có phần hàng riêng trong một đợt: đã mua bao nhiêu món này ở đợt `restock`."""

    __tablename__ = "garden_purchases"

    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), primary_key=True)
    item_code: Mapped[str] = mapped_column(String(64), primary_key=True)
    restock: Mapped[int] = mapped_column(Integer, nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
