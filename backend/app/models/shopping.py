"""Tủ đồ, bộ trang phục đã lưu, giỏ mua sắm và tồn kho theo ngày."""
from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, CheckConstraint, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.services.clock import utcnow


class WardrobeItem(Base):
    """Món đồ mặc đã sở hữu, mã "<chỗ>:<id>" (vd. outfit:puffer). Màu tóc là "hair_color:<id>"."""

    __tablename__ = "wardrobe_items"

    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), primary_key=True)
    item_code: Mapped[str] = mapped_column(String(64), primary_key=True)
    acquired_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class OutfitPreset(Base):
    """Bộ trang phục đã lưu. data: {shirt_color, slots: {chỗ: id}}."""

    __tablename__ = "outfit_presets"
    __table_args__ = (UniqueConstraint("character_id", "slot", name="uq_outfit_presets_slot"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), nullable=False)
    slot: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String(32), nullable=False)
    data: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    saved_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)


class ShoppingBasket(Base):
    """Giỏ đang cầm (mỗi nhân vật một giỏ). items: {mã: {qty, price}}, giá chốt lúc bỏ món vào giỏ."""

    __tablename__ = "shopping_baskets"

    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), primary_key=True)
    shop_id: Mapped[str] = mapped_column(String(32), nullable=False)
    items: Mapped[dict[str, dict[str, int]]] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class ShopStock(Base):
    """Số đã bán trong ngày của món có giới hạn (chung cho mọi người chơi). Sang ngày mới thì đếm lại từ 0."""

    __tablename__ = "shop_stock"
    __table_args__ = (CheckConstraint("sold >= 0", name="ck_shop_stock_sold"),)

    shop_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    item_code: Mapped[str] = mapped_column(String(64), primary_key=True)
    day: Mapped[int] = mapped_column(Integer, nullable=False)
    sold: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
