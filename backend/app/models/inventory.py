"""Túi đồ và sổ ghi giao dịch tiền."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.services.clock import utcnow


class InventoryItem(Base):
    """Một chồng vật phẩm cùng loại trong túi (cá, nông sản, hạt giống)."""

    __tablename__ = "inventory_items"
    __table_args__ = (
        UniqueConstraint("character_id", "item_code", name="uq_inventory_character_item"),
        CheckConstraint("quantity > 0", name="ck_inventory_quantity_positive"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), nullable=False, index=True)
    item_code: Mapped[str] = mapped_column(String(64), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)


class CurrencyTransaction(Base):
    """Sổ cái tiền: mọi thay đổi số xu đều được ghi lại để kiểm tra/đối soát."""

    __tablename__ = "currency_transactions"
    __table_args__ = (Index("ix_currency_tx_character_created", "character_id", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), nullable=False)
    delta: Mapped[int] = mapped_column(BigInteger, nullable=False)
    balance_after: Mapped[int] = mapped_column(BigInteger, nullable=False)
    reason: Mapped[str] = mapped_column(String(32), nullable=False)
    ref: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
