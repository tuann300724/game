"""Kỹ năng của nhân vật (câu cá, làm nông...)."""
from __future__ import annotations

from sqlalchemy import BigInteger, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class CharacterSkill(Base):
    __tablename__ = "character_skills"
    # Giai đoạn 5: phục vụ bảng xếp hạng kỹ năng
    __table_args__ = (Index("ix_character_skills_rank", "skill_code", "level", "exp"),)

    character_id: Mapped[int] = mapped_column(ForeignKey("characters.id", ondelete="CASCADE"), primary_key=True)
    skill_code: Mapped[str] = mapped_column(String(32), primary_key=True)
    level: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    exp: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
