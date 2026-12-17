"""Exp, cấp độ nhân vật và kỹ năng."""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Character, CharacterSkill
from app.services.game_data import ExpTrack, LevelCurve, get_game_data

TOTAL = "total"  # mã của kinh nghiệm Tổng, đứng cạnh mã các kỹ năng trong skills.json


@dataclass
class LevelGain:
    """Kết quả cộng exp: cấp mới, exp còn lại và có lên cấp không."""

    level: int
    exp: int
    exp_to_next: int
    gained: int
    leveled_up: bool


def apply_exp(level: int, exp: int, amount: int, curve: LevelCurve) -> tuple[int, int]:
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


def reward_work(db: Session, character: Character, code: str, exp: int) -> dict[str, Any]:
    """Câu được cá / thu hoạch: cộng exp cho đúng kỹ năng đó và cho cấp Tổng. Trả về phần gửi client."""
    skill = add_skill_exp(db, character.id, code, exp)
    total = add_character_exp(character, max(1, math.ceil(exp / 2)))
    return {"skill": {"code": code, **skill.__dict__}, "character_level_up": total.leveled_up}


# ---------- Lợi ích theo cấp ----------
def track_of(code: str) -> ExpTrack:
    data = get_game_data()
    return data.leveling if code == TOTAL else data.skills.skills[code]


def benefits(code: str, level: int) -> dict[str, float]:
    """Mọi mức giảm (0..1) của một loại kinh nghiệm ở cấp này. Câu cá, trồng cây và đi bộ đều lấy từ đây."""
    return {key: perk.at(level) for key, perk in track_of(code).perks.items()}


def levels_of(db: Session, character: Character) -> dict[str, int]:
    """Cấp hiện tại của cả ba loại. Chỉ đọc, kỹ năng chưa có dòng trong DB thì tính là cấp 1."""
    rows = db.scalars(select(CharacterSkill).where(CharacterSkill.character_id == character.id))
    return {TOTAL: character.level, **dict.fromkeys(get_game_data().skills.skills, 1), **{s.skill_code: s.level for s in rows}}


def _unlocks(code: str) -> list[tuple[int, str]]:
    """(cấp cần có, tên món) của mọi thứ mở theo loại kinh nghiệm này."""
    data = get_game_data()
    if code == "fishing":
        return [(i.required_fishing_level, i.name) for i in (*data.fish.rods, *data.fish.baits, *data.fish.tackle)]
    if code == "farming":
        return [(c.min_farming_level, f"hạt {c.name}") for c in data.crops.crops]
    return [(t.required_level, t.name) for t in data.housing.templates] + [(f.min_level, f.name) for f in data.furniture.items if not f.found_only]


def track_summary(code: str, level: int, exp: int) -> dict[str, Any]:
    """Một loại kinh nghiệm để hiện trên client: cấp, exp, lợi ích đang có, lợi ích cấp sau, món sắp mở."""
    data = get_game_data()
    track = track_of(code)
    curve = data.leveling if code == TOTAL else data.skills

    def view(at: int) -> list[dict[str, Any]]:
        return [{"id": key, "percent": round(value * 100, 1), "text": track.perks[key].text}
                for key, value in benefits(code, at).items()]

    ahead = sorted(u for u in _unlocks(code) if level < u[0] <= curve.max_level)
    return {
        "name": track.name, "icon": track.icon, "color": track.color,
        "level": level, "exp": exp, "exp_to_next": curve.exp_to_next(level),
        "benefits": view(level),
        "next_benefits": view(level + 1) if level < curve.max_level else None,
        "next_unlock": {"level": ahead[0][0], "names": [n for lv, n in ahead if lv == ahead[0][0]]} if ahead else None,
    }


def skills_summary(db: Session, character_id: int) -> dict[str, dict[str, Any]]:
    rows = get_skills(db, character_id)
    return {code: track_summary(code, rows[code].level, rows[code].exp) for code in get_game_data().skills.skills}
