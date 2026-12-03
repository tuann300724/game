"""Nghiệp vụ nhân vật: tạo nhân vật, đọc thông tin, lưu vị trí (có chống gian lận)."""
from __future__ import annotations

import re
import unicodedata
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Character, User
from app.schemas.character import CharacterOut, PositionResult
from app.services import clock
from app.services.errors import GameError
from app.services.game_data import HOME_MAP, WorldConfig, get_game_data
from app.services.inventory_service import add_item
from app.services.movement import check_step
from app.services.progression import get_skills, skills_summary

# Tên nhân vật: chữ cái (kể cả tiếng Việt có dấu), số, khoảng trắng và gạch dưới
_NAME_ALLOWED = re.compile(r"^\w(?:[\w ]*\w)?$", re.UNICODE)


def _normalize_name(raw: str) -> str:
    """Chuẩn hóa Unicode (NFC) và gộp khoảng trắng liên tiếp."""
    name = unicodedata.normalize("NFC", raw)
    return " ".join(name.split())


def validate_name(raw: str) -> str:
    rules = get_game_data().character.name_rules
    name = _normalize_name(raw)
    if not (rules.min_length <= len(name) <= rules.max_length):
        raise GameError(
            "NAME_LENGTH",
            f"Tên nhân vật phải dài từ {rules.min_length} đến {rules.max_length} ký tự.",
            422,
        )
    if not _NAME_ALLOWED.match(name):
        raise GameError(
            "NAME_INVALID",
            "Tên chỉ được chứa chữ cái, chữ số, khoảng trắng và dấu gạch dưới.",
            422,
        )
    return name


def to_out(db: Session, character: Character) -> CharacterOut:
    """Thông tin nhân vật gửi client (kèm cần câu và kỹ năng từ giai đoạn 3)."""
    data = get_game_data()
    leveling = data.leveling
    return CharacterOut(
        id=character.id,
        name=character.name,
        hair_color=character.hair_color,
        shirt_color=character.shirt_color,
        map_id=character.map_id,
        x=character.pos_x,
        y=character.pos_y,
        coins=character.coins,
        level=character.level,
        exp=character.exp,
        exp_to_next=leveling.exp_to_next(character.level),
        rod_level=character.rod_level,
        rod_name=data.fish.rod(character.rod_level).name,
        skills=skills_summary(db, character.id),
    )


def map_of(character: Character) -> WorldConfig:
    """Bản đồ nhân vật đang đứng: Sảnh chính (hub) hoặc đảo riêng (home)."""
    data = get_game_data()
    return data.map(character.map_id) or data.home


def get_character(db: Session, user: User) -> Character:
    character = db.scalar(select(Character).where(Character.user_id == user.id))
    if character is None:
        raise GameError("NO_CHARACTER", "Bạn chưa tạo nhân vật.", 404)
    # Bản đồ lạ hoặc vị trí không còn đi được (vd. bản đồ vừa đổi) → đưa về trước cửa nhà trên đảo riêng
    data = get_game_data()
    world = data.map(character.map_id)
    if world is None or not world.is_walkable(character.pos_x, character.pos_y):
        character.map_id = HOME_MAP
        character.pos_x, character.pos_y = data.home.spawn.x, data.home.spawn.y
        character.pos_updated_at = clock.utcnow()
        db.commit()
    return character


def create_character(db: Session, user: User, name: str, hair_color: str, shirt_color: str) -> Character:
    data = get_game_data()
    cfg = data.character

    if db.scalar(select(Character.id).where(Character.user_id == user.id)) is not None:
        raise GameError("CHARACTER_EXISTS", "Tài khoản này đã có nhân vật.", 409)

    clean_name = validate_name(name)
    hair = hair_color.lower()
    shirt = shirt_color.lower()
    if hair not in cfg.hair_hex_set:
        raise GameError("INVALID_HAIR_COLOR", "Màu tóc không có trong bảng màu.", 422)
    if shirt not in cfg.shirt_hex_set:
        raise GameError("INVALID_SHIRT_COLOR", "Màu áo không có trong bảng màu.", 422)

    name_key = clean_name.casefold()
    if db.scalar(select(Character.id).where(Character.name_key == name_key)) is not None:
        raise GameError("NAME_TAKEN", "Tên nhân vật đã có người dùng.", 409)

    start = cfg.starting_stats
    character = Character(
        user_id=user.id,
        name=clean_name,
        name_key=name_key,
        hair_color=hair,
        shirt_color=shirt,
        # Người mới bắt đầu ngay trên đảo riêng, trước cửa căn nhà được tặng
        map_id=HOME_MAP,
        pos_x=data.home.spawn.x,
        pos_y=data.home.spawn.y,
        pos_updated_at=clock.utcnow(),
        coins=start.coins,
        level=start.level,
        exp=start.exp,
        rod_level=cfg.starting_rod_level,
    )
    db.add(character)
    try:
        db.flush()
        # Quà khởi đầu: vài túi hạt giống để bắt đầu làm nông ngay
        for code, qty in cfg.starting_items.items():
            add_item(db, character.id, code, qty)
        get_skills(db, character.id)
        from app.services.house_service import ensure_house

        ensure_house(db, character)  # căn nhà to, rỗng trên đảo riêng
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise GameError("NAME_TAKEN", "Tên nhân vật đã có người dùng hoặc tài khoản đã có nhân vật.", 409) from exc
    db.refresh(character)
    return character


def evaluate_move(character: Character, x: float, y: float, now: datetime) -> str | None:
    """Kiểm tra vị trí client báo lên so với vị trí server đã chấp nhận (luật ở services/movement.py)."""
    data = get_game_data()
    elapsed = (now - character.pos_updated_at).total_seconds()
    return check_step((character.pos_x, character.pos_y), (x, y), elapsed, data.actions.movement, map_of(character))


def apply_move(character: Character, x: float, y: float, now: datetime) -> None:
    character.pos_x = round(x, 2)
    character.pos_y = round(y, 2)
    character.pos_updated_at = now


def save_position(db: Session, user: User, x: float, y: float) -> PositionResult:
    """Kiểm tra và lưu vị trí mới. Nếu từ chối, trả về vị trí hợp lệ cuối cùng để client kéo nhân vật về."""
    cooldown = get_game_data().actions.cooldowns_seconds["position_save"]
    character = get_character(db, user)
    now = clock.utcnow()
    elapsed = (now - character.pos_updated_at).total_seconds()

    if elapsed < cooldown:
        raise GameError(
            "COOLDOWN",
            "Đang lưu vị trí, thử lại sau giây lát.",
            429,
            details={"retry_after": round(cooldown - elapsed, 2)},
        )

    reason = evaluate_move(character, x, y, now)
    if reason is not None:
        return PositionResult(accepted=False, x=character.pos_x, y=character.pos_y, reason=reason)

    apply_move(character, x, y, now)
    db.commit()
    return PositionResult(accepted=True, x=character.pos_x, y=character.pos_y)
