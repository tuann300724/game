"""Nhà ở, nội thất, bố cục, sổ lưu bút, lượt thích."""
from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.services.clock import utcnow


class House(Base):
    """Một căn nhà đặt trên một lô đất của bản đồ (mỗi lô tối đa một nhà)."""

    __tablename__ = "houses"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), nullable=False, index=True)
    template_id: Mapped[str] = mapped_column(String(32), nullable=False)
    # Thời còn lô đất chung ở Sảnh; nay nhà nằm trên đảo riêng nên luôn NULL (giữ cột cho dữ liệu cũ)
    lot_index: Mapped[int | None] = mapped_column(Integer, unique=True, nullable=True)
    # Ngoại thất
    wall_color: Mapped[str] = mapped_column(String(7), nullable=False)
    roof_color: Mapped[str] = mapped_column(String(7), nullable=False)
    fence_style: Mapped[str] = mapped_column(String(32), nullable=False)
    mailbox_style: Mapped[str] = mapped_column(String(32), nullable=False)
    sign_text: Mapped[str] = mapped_column(String(40), nullable=False, default="")
    # Nội thất chung
    floor_style: Mapped[str] = mapped_column(String(32), nullable=False)
    wallpaper: Mapped[str] = mapped_column(String(32), nullable=False)
    lighting: Mapped[str] = mapped_column(String(32), nullable=False)
    lights_on: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    # private | friends | public
    access: Mapped[str] = mapped_column(String(16), nullable=False, default="friends")
    beauty_score: Mapped[int] = mapped_column(Integer, nullable=False, default=0, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)


class FurnitureInventory(Base):
    """Đồ nội thất đang nằm trong kho (chưa đặt). Tổng sở hữu = kho + đã đặt."""

    __tablename__ = "furniture_inventory"
    __table_args__ = (CheckConstraint("quantity >= 0", name="ck_furniture_inventory_quantity"),)

    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), primary_key=True)
    furniture_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class PlacedFurniture(Base):
    """Một món đồ đang được đặt trong/ngoài nhà.

    layer: rug (thảm) | floor (đồ sàn) | top (đặt lên đồ khác) | wall (treo tường) | garden (sân vườn, x = số ô vườn)
    """

    __tablename__ = "placed_furniture"
    __table_args__ = (
        CheckConstraint("rotation >= 0 AND rotation <= 3", name="ck_placed_rotation"),
        Index("ix_placed_house_floor", "house_id", "floor"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    house_id: Mapped[int] = mapped_column(ForeignKey("houses.id", ondelete="CASCADE"), nullable=False)
    furniture_id: Mapped[str] = mapped_column(String(64), nullable=False)
    floor: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # Phòng chứa món đồ (house_templates.json); trống với đồ vườn và đồ của bản chưa chia phòng, chờ chuyển lúc khởi động
    room_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    layer: Mapped[str] = mapped_column(String(8), nullable=False)
    x: Mapped[int] = mapped_column(Integer, nullable=False)
    y: Mapped[int] = mapped_column(Integer, nullable=False)
    rotation: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class HouseFixtureSkin(Base):
    """Kiểu dáng đã chọn cho một thiết bị cố định; không có dòng = kiểu mặc định. Vị trí thiết bị nằm ở mẫu nhà."""

    __tablename__ = "house_fixtures"

    house_id: Mapped[int] = mapped_column(ForeignKey("houses.id", ondelete="CASCADE"), primary_key=True)
    fixture_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    skin: Mapped[str] = mapped_column(String(32), nullable=False)


class HouseLayout(Base):
    """Bố cục nội thất đã lưu vào slot để đổi phong cách nhanh."""

    __tablename__ = "house_layouts"
    __table_args__ = (UniqueConstraint("house_id", "slot", name="uq_house_layout_slot"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    house_id: Mapped[int] = mapped_column(ForeignKey("houses.id", ondelete="CASCADE"), nullable=False)
    slot: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String(40), nullable=False)
    data: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    saved_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class GuestbookEntry(Base):
    __tablename__ = "guestbook"
    __table_args__ = (Index("ix_guestbook_house_created", "house_id", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    house_id: Mapped[int] = mapped_column(ForeignKey("houses.id", ondelete="CASCADE"), nullable=False)
    author_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), nullable=False)
    message: Mapped[str] = mapped_column(String(500), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class HouseLike(Base):
    __tablename__ = "house_likes"

    house_id: Mapped[int] = mapped_column(ForeignKey("houses.id", ondelete="CASCADE"), primary_key=True)
    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class Friendship(Base):
    """Quan hệ bạn bè tối giản (cần cho quyền truy cập "chỉ bạn bè"). pending | accepted."""

    __tablename__ = "friendships"
    __table_args__ = (UniqueConstraint("requester_id", "addressee_id", name="uq_friendship_pair"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    requester_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), nullable=False, index=True)
    addressee_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="pending")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    responded_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
