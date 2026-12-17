"""Sức khỏe nhân vật: chỉ số hiện tại và các trạng thái (bệnh, tác dụng thuốc, lần uống thuốc)."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, Float, ForeignKey, Index, Integer, String, false
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.services.clock import utcnow


class CharacterVitals(Base):
    __tablename__ = "character_vitals"
    __table_args__ = (
        CheckConstraint("stamina >= 0 AND stamina <= 100", name="ck_vitals_stamina"),
        CheckConstraint("health >= 0 AND health <= 100", name="ck_vitals_health"),
        CheckConstraint("wetness >= 0 AND wetness <= 100", name="ck_vitals_wetness"),
    )

    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), primary_key=True)
    stamina: Mapped[float] = mapped_column(Float, nullable=False, default=100, server_default="100")
    health: Mapped[float] = mapped_column(Float, nullable=False, default=100, server_default="100")
    # Thân nhiệt do môi trường; phần sốt cộng thêm khi hiển thị
    body_temp: Mapped[float] = mapped_column(Float, nullable=False, default=37, server_default="37")
    wetness: Mapped[float] = mapped_column(Float, nullable=False, default=0, server_default="0")
    # Số phút bị lạnh gần đây (tăng khi lạnh, giảm khi ấm)
    cold_minutes: Mapped[float] = mapped_column(Float, nullable=False, default=0, server_default="0")
    # Mức say sóng 0..100 (data/sea.json → seasick)
    seasick: Mapped[float] = mapped_column(Float, nullable=False, default=0, server_default="0")
    resting: Mapped[str] = mapped_column(String(8), nullable=False, default="idle", server_default="idle")
    relaxed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=false())
    last_work_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_tick_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)
    # Khóa lạc quan: hai lượt cập nhật trùng nhau thì lượt sau thất bại thay vì ghi đè
    revision: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")


class StatusEffect(Base):
    """category: illness (kind = id bệnh) · buff, dose (kind = id thuốc) · immune.

    Còn hiệu lực khi ends_at trống hoặc ở tương lai.
    """

    __tablename__ = "status_effects"
    __table_args__ = (Index("ix_status_effects_character_ends", "character_id", "ends_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), nullable=False)
    category: Mapped[str] = mapped_column(String(16), nullable=False)
    kind: Mapped[str] = mapped_column(String(32), nullable=False)
    severity: Mapped[float] = mapped_column(Float, nullable=False, default=0, server_default="0")
    # Thời gian bệnh đã tiến triển (không tính phần offline vượt giới hạn)
    progress_minutes: Mapped[float] = mapped_column(Float, nullable=False, default=0, server_default="0")
    untreated_minutes: Mapped[float] = mapped_column(Float, nullable=False, default=0, server_default="0")
    started_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)
    ends_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
