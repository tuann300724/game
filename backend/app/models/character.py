"""Model nhân vật trong game (mỗi tài khoản một nhân vật ở giai đoạn này)."""
from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import JSON, BigInteger, CheckConstraint, DateTime, Float, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.services.clock import utcnow

if TYPE_CHECKING:
    from app.models.user import User


class Character(Base):
    __tablename__ = "characters"
    __table_args__ = (
        CheckConstraint("coins >= 0", name="ck_characters_coins_non_negative"),
        CheckConstraint("level >= 1", name="ck_characters_level_positive"),
        CheckConstraint("exp >= 0", name="ck_characters_exp_non_negative"),
        # Giai đoạn 5: phục vụ bảng xếp hạng
        Index("ix_characters_coins", "coins"),
        Index("ix_characters_level_exp", "level", "exp"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(32), nullable=False)
    # Tên chuẩn hóa (chữ thường) để kiểm tra trùng tên không phân biệt hoa/thường
    name_key: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    hair_color: Mapped[str] = mapped_column(String(7), nullable=False)
    shirt_color: Mapped[str] = mapped_column(String(7), nullable=False)
    gender: Mapped[str] = mapped_column(String(16), nullable=False, default="neutral", server_default="neutral")
    body_type: Mapped[str] = mapped_column(String(16), nullable=False, default="normal", server_default="normal")
    # Tủ đồ: kiểu tóc và trang phục (đổi được bất cứ lúc nào)
    hair_style: Mapped[str] = mapped_column(String(16), nullable=False, default="classic", server_default="classic")
    outfit: Mapped[str] = mapped_column(String(16), nullable=False, default="tee", server_default="tee")
    # Nhân vật pixel: {face, eyes, bottom, shoes, headwear, accessory}; thiếu mục nào client dùng mặc định theo giới tính
    look: Mapped[dict[str, str]] = mapped_column(JSON, nullable=False, default=dict, server_default="{}")

    map_id: Mapped[str] = mapped_column(String(32), nullable=False, default="island")
    pos_x: Mapped[float] = mapped_column(Float, nullable=False)
    pos_y: Mapped[float] = mapped_column(Float, nullable=False)
    pos_updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    # Lần dịch chuyển gần nhất (tính hồi chiêu)
    teleported_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    coins: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    level: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    exp: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    # Cấp balo (data/items.json → backpacks)
    bag_level: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")
    # Cấp ao cá (data/pond.json → levels)
    pond_level: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")
    # Cần và mồi đang dùng (các cần đã mua nằm ở bảng character_rods)
    bait_id: Mapped[str] = mapped_column(String(32), nullable=False, default="worm", server_default="worm")
    # Ngày (lịch trong game) nhận cứu trợ gần nhất ở Tiệm Cá
    free_bait_day: Mapped[int | None] = mapped_column(Integer, nullable=True)
    free_repair_day: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Số cá liên tiếp chưa gặp loài hiếm (data/fish.json → config.pity)
    fish_pity: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    # Địa chỉ ảnh đại diện đã tải lên (character_avatars.token), trống thì dùng gương mặt nhân vật
    avatar: Mapped[str | None] = mapped_column(String(32), nullable=True)
    # Đã mở mấy luống đất mua thêm (data/garden.json → beds)
    garden_beds: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    rod_level: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")

    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )

    user: Mapped[User] = relationship(back_populates="character")
