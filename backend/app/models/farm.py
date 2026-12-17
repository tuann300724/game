"""Ô đất ruộng của từng nhân vật."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, Float, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.services.clock import utcnow


class FarmPlot(Base):
    """Trạng thái một ô ruộng (ô 'F' trên bản đồ) của một nhân vật.

    Sự phát triển được "quyết toán" mỗi khi có thao tác hoặc khi đọc:
    growth_minutes là số phút phát triển tương đương đã tích lũy đến growth_updated_at.
    """

    __tablename__ = "farm_plots"
    __table_args__ = (UniqueConstraint("character_id", "tile_x", "tile_y", name="uq_farm_plot_tile"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), nullable=False, index=True)
    tile_x: Mapped[int] = mapped_column(Integer, nullable=False)
    tile_y: Mapped[int] = mapped_column(Integer, nullable=False)
    # tilled (đã cuốc, trống) | planted | withered
    state: Mapped[str] = mapped_column(String(16), nullable=False, default="tilled")
    crop_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    planted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_watered_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Đất còn ẩm đến thời điểm này (do tưới hoặc mưa)
    wet_until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    growth_minutes: Mapped[float] = mapped_column(Float, nullable=False, default=0)
    growth_updated_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    withered_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Khu vườn: màu (gold/rainbow, chỉ lộ khi lớn được nửa chặng), đột biến thời tiết, số ngẫu nhiên riêng của cây
    color: Mapped[str | None] = mapped_column(String(16), nullable=True)
    weather_mut: Mapped[str | None] = mapped_column(String(16), nullable=True)
    roll: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    mutated_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)  # đã xét đột biến tới lúc này
    harvests: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")  # đã hái mấy lứa
    ripe_minutes: Mapped[float] = mapped_column(Float, nullable=False, default=0, server_default="0")  # chín mà chưa hái bao lâu rồi
    # Vòi phun: lớn nhanh hơn tới lúc này; chong chóng: dễ đột biến hơn tới lúc này
    boost_until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    boost_mult: Mapped[float] = mapped_column(Float, nullable=False, default=1, server_default="1")
    luck_until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    luck_mult: Mapped[float] = mapped_column(Float, nullable=False, default=1, server_default="1")
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)
