"""Exp, cấp độ nhân vật và kỹ năng."""
from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Character, CharacterSkill
from app.services.game_data import LevelingConfig, get_game_data


@dataclass
class LevelGain:
    """Kết quả cộng exp: cấp mới, exp còn lại và có lên cấp không."""

    level: int
    exp: int
    exp_to_next: int
    gained: int
    leveled_up: bool


def apply_exp(level: int, exp: int, amount: int, curve: LevelingConfig) -> tuple[int, int]:
    """Cộng exp và lên cấp (có thể lên nhiều cấp một lúc). Ở cấp tối đa thì exp giữ 0."""
    exp += max(0, amount)
    while level < curve.max_level:
        need = curve.exp_to_next(level)
        if exp < need:
            break
        exp -= need
        level += 1
    if level >= curve.max_level:
        exp = 0
    return level, exp


def add_character_exp(character: Character, amount: int) -> LevelGain:
    curve = get_game_data().leveling
    old = character.level
    character.level, character.exp = apply_exp(character.level, character.exp, amount, curve)
    return LevelGain(character.level, character.exp, curve.exp_to_next(character.level), amount, character.level > old)


def get_skills(db: Session, character_id: int) -> dict[str, CharacterSkill]:
    """Mọi kỹ năng của nhân vật; tự tạo dòng còn thiếu (ở cấp 1)."""
    rows = {s.skill_code: s for s in db.scalars(select(CharacterSkill).where(CharacterSkill.character_id == character_id))}
    for code in get_game_data().skills.skills:
        if code not in rows:
            skill = CharacterSkill(character_id=character_id, skill_code=code, level=1, exp=0)
            db.add(skill)
            rows[code] = skill
    return rows


def add_skill_exp(db: Session, character_id: int, code: str, amount: int) -> LevelGain:
    curve = get_game_data().skills
    skill = get_skills(db, character_id)[code]
    old = skill.level
    skill.level, skill.exp = apply_exp(skill.level, skill.exp, amount, curve)
    return LevelGain(skill.level, skill.exp, curve.exp_to_next(skill.level), amount, skill.level > old)


def skills_summary(db: Session, character_id: int) -> dict[str, dict[str, object]]:
    cfg = get_game_data().skills
    return {
        code: {"name": cfg.skills[code].name, "level": s.level, "exp": s.exp, "exp_to_next": cfg.exp_to_next(s.level)}
        for code, s in get_skills(db, character_id).items()
        if code in cfg.skills
    }
