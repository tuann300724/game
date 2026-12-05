"""Nghiệp vụ nhân vật: tạo nhân vật, đọc thông tin, lưu vị trí (có chống gian lận)."""
from __future__ import annotations

import re
import unicodedata
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Character, User
from app.schemas.character import CharacterOut, PositionResult
from app.services import clock
from app.services.errors import GameError
from app.services.game_data import HOME_MAP, HUB_MAP, WorldConfig, get_game_data
from app.services.inventory_service import add_item, change_coins, remove_item
from app.services.movement import check_step
from app.services.progression import add_character_exp, get_skills, skills_summary

MAX_ENERGY = 100
REGEN_SECONDS = 8


def sync_energy(character: Character, now: datetime | None = None) -> int:
    """Cập nhật hồi thể lực thụ động theo thời gian đã trôi qua."""
    t = now or clock.utcnow()
    last = character.energy_updated_at or t
    elapsed = max(0.0, (t - last).total_seconds())
    ticks = int(elapsed // REGEN_SECONDS)
    if ticks > 0:
        character.energy = min(MAX_ENERGY, character.energy + ticks)
        character.energy_updated_at = last + timedelta(seconds=ticks * REGEN_SECONDS)
    elif character.energy_updated_at is None:
        character.energy_updated_at = t
    return character.energy


def consume_energy(character: Character, amount: int, now: datetime | None = None) -> int:
    """Tiêu hao thể lực khi lao động (không chặn cứng khi hết lực)."""
    t = now or clock.utcnow()
    sync_energy(character, t)
    character.energy = max(0, character.energy - max(0, amount))
    character.energy_updated_at = t
    return character.energy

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
    """Thông tin nhân vật gửi client (kèm cần câu, kỹ năng và thể lực)."""
    data = get_game_data()
    leveling = data.leveling
    energy = sync_energy(character)
    return CharacterOut(
        id=character.id,
        name=character.name,
        hair_color=character.hair_color,
        shirt_color=character.shirt_color,
        gender=character.gender,
        body_type=character.body_type,
        hair_style=character.hair_style,
        outfit=character.outfit,
        map_id=character.map_id,
        x=character.pos_x,
        y=character.pos_y,
        coins=character.coins,
        level=character.level,
        exp=character.exp,
        exp_to_next=leveling.exp_to_next(character.level),
        energy=energy,
        max_energy=MAX_ENERGY,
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


def create_character(
    db: Session,
    user: User,
    name: str,
    hair_color: str,
    shirt_color: str,
    gender: str = "neutral",
    body_type: str = "normal",
) -> Character:
    data = get_game_data()
    cfg = data.character

    if db.scalar(select(Character.id).where(Character.user_id == user.id)) is not None:
        raise GameError("CHARACTER_EXISTS", "Tài khoản này đã có nhân vật.", 409)

    clean_name = validate_name(name)
    hair = hair_color.lower()
    shirt = shirt_color.lower()
    clean_gender = gender.lower()
    clean_body = body_type.lower()
    if hair not in cfg.hair_hex_set:
        raise GameError("INVALID_HAIR_COLOR", "Màu tóc không có trong bảng màu.", 422)
    if shirt not in cfg.shirt_hex_set:
        raise GameError("INVALID_SHIRT_COLOR", "Màu áo không có trong bảng màu.", 422)
    if clean_gender not in cfg.gender_id_set:
        raise GameError("INVALID_GENDER", "Giới tính không hợp lệ.", 422)
    if clean_body not in cfg.body_type_id_set:
        raise GameError("INVALID_BODY_TYPE", "Thể trạng không hợp lệ.", 422)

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
        gender=clean_gender,
        body_type=clean_body,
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


def update_appearance(
    db: Session, user: User, hair_color: str, shirt_color: str, hair_style: str, outfit: str
) -> Character:
    """Tủ đồ: đổi màu tóc, kiểu tóc, trang phục và màu áo (miễn phí)."""
    cfg = get_game_data().character
    character = get_character(db, user)
    hair, shirt = hair_color.lower(), shirt_color.lower()
    style, clothes = hair_style.lower(), outfit.lower()
    if hair not in cfg.hair_hex_set:
        raise GameError("INVALID_HAIR_COLOR", "Màu tóc không có trong bảng màu.", 422)
    if shirt not in cfg.shirt_hex_set:
        raise GameError("INVALID_SHIRT_COLOR", "Màu áo không có trong bảng màu.", 422)
    if style not in cfg.hair_style_id_set:
        raise GameError("INVALID_HAIR_STYLE", "Kiểu tóc không hợp lệ.", 422)
    if clothes not in cfg.outfit_id_set:
        raise GameError("INVALID_OUTFIT", "Trang phục không hợp lệ.", 422)
    character.hair_color, character.shirt_color = hair, shirt
    character.hair_style, character.outfit = style, clothes
    db.commit()
    db.refresh(character)
    return character


def evaluate_move(character: Character, x: float, y: float, now: datetime) -> str | None:
    """Kiểm tra vị trí client báo lên so với vị trí server đã chấp nhận (luật ở services/movement.py)."""
    data = get_game_data()
    elapsed = (now - character.pos_updated_at).total_seconds()
    return check_step((character.pos_x, character.pos_y), (x, y), elapsed, data.actions.movement, map_of(character))


def rest_character(db: Session, user: User, mode: str) -> tuple[Character, int]:
    """Nghỉ ngơi (ngồi ghế / nằm giường) để hồi thể lực."""
    character = get_character(db, user)
    now = clock.utcnow()
    sync_energy(character, now)
    before = character.energy
    gain = MAX_ENERGY if mode == "sleep" else 25
    character.energy = min(MAX_ENERGY, character.energy + gain)
    character.energy_updated_at = now
    db.commit()
    db.refresh(character)
    return character, character.energy - before


def eat_item(db: Session, user: User, item_code: str) -> tuple[Character, str, int, int]:
    """Ăn nông sản trong túi đồ để hồi thể lực."""
    data = get_game_data()
    item = data.items.get(item_code)
    if item is None or item.category != "crop":
        raise GameError("NOT_EDIBLE", "Món này không ăn được đâu.", 422)
    character = get_character(db, user)
    now = clock.utcnow()
    sync_energy(character, now)
    remaining = remove_item(db, character.id, item_code, 1)
    restore = min(45, 15 + item.sell_price // 2)
    before = character.energy
    character.energy = min(MAX_ENERGY, character.energy + restore)
    character.energy_updated_at = now
    db.commit()
    db.refresh(character)
    return character, item.name, character.energy - before, remaining


_BUILDING_SERVICES: dict[tuple[str, str], dict[str, Any]] = {
    ("Tiệm Bánh Ngọt", "cupcake"): {"cost": 25, "energy": 25, "exp": 2, "msg": "Bánh Cupcake dâu ngọt lịm! (+25⚡, +2 EXP)"},
    ("Tiệm Bánh Ngọt", "croissant"): {"cost": 40, "energy": 45, "exp": 3, "msg": "Bánh sừng bò bơ thơm phức! (+45⚡, +3 EXP)"},
    ("Tiệm Bánh Ngọt", "cake"): {"cost": 65, "energy": 75, "exp": 5, "msg": "Bánh kem kẹo bông siêu ngon! (+75⚡, +5 EXP)"},
    ("Quán Trà Sữa", "milk_tea"): {"cost": 30, "energy": 30, "exp": 2, "msg": "Trà sữa trân châu đường đen mát lạnh! (+30⚡, +2 EXP)"},
    ("Quán Trà Sữa", "matcha"): {"cost": 45, "energy": 48, "exp": 3, "msg": "Matcha kem cheese béo ngậy! (+48⚡, +3 EXP)"},
    ("Quán Mì", "ramen"): {"cost": 50, "energy": 55, "exp": 4, "msg": "Tô mì nóng hổi đầy năng lượng! (+55⚡, +4 EXP)"},
    ("Quán Mì", "seafood_noodle"): {"cost": 80, "energy": 90, "exp": 6, "msg": "Mì hải sản đặc biệt thơm ngon! (+90⚡, +6 EXP)"},
    ("Quán Kem", "vanilla_cone"): {"cost": 20, "energy": 20, "exp": 2, "msg": "Kem vani mát rượi! (+20⚡, +2 EXP)"},
    ("Quán Kem", "berry_sundae"): {"cost": 45, "energy": 45, "exp": 4, "msg": "Kem dâu nhiệt đới sảng khoái! (+45⚡, +4 EXP)"},
    ("Nhà Hàng Biển", "grilled_fish"): {"cost": 90, "energy": 95, "exp": 8, "msg": "Cá nướng bơ tỏi thơm lừng! (+95⚡, +8 EXP)"},
    ("Nhà Hàng Biển", "seafood_feast"): {"cost": 140, "energy": 100, "exp": 12, "msg": "Đại tiệc hải sản! Thể lực hồi đầy và thêm +12 EXP!"},
    ("Khách Sạn Mây", "cloud_nap"): {"cost": 40, "energy": 100, "exp": 4, "msg": "Giấc ngủ trên giường mây thật êm ái! Thể lực đã hồi đầy!"},
    ("Tiệm Hoa", "bouquet"): {"cost": 35, "energy": 25, "exp": 4, "msg": "Hương hoa đồng nội giúp tinh thần phơi phới! (+25⚡, +4 EXP)"},
    ("Tiệm Thú Cưng", "pet_cat"): {"cost": 0, "energy": 10, "exp": 1, "msg": "Mèo Mây kêu meo meo thích thú! (+10⚡, +1 EXP)"},
    ("Tiệm Thú Cưng", "treat_pet"): {"cost": 20, "energy": 25, "exp": 3, "msg": "Các bé thú cưng vui sướng quấn quýt bên bạn! (+25⚡, +3 EXP)"},
    ("Lò Rèn", "polish_rod"): {"cost": 30, "energy": 15, "exp": 5, "msg": "Đã đánh bóng cần câu sáng bóng! (+15⚡, +5 EXP)"},
    ("Tiệm Sách", "read_guide"): {"cost": 0, "energy": 5, "exp": 2, "msg": "Đọc sách bổ ích giúp bạn mở mang kiến thức đảo! (+5⚡, +2 EXP)"},
    ("Tiệm Đồ Chơi", "lucky_spin"): {"cost": 30, "energy": 15, "exp": 3, "msg": "Quay hộp quà may mắn!"},
}


def visit_building(
    db: Session, user: User, building_name: str, action_id: str, x: float, y: float
) -> tuple[Character, str]:
    """Tương tác dịch vụ tại các quán ở Sảnh Chính."""
    import math
    import random

    data = get_game_data()
    character = get_character(db, user)
    if character.map_id != HUB_MAP:
        raise GameError("WRONG_MAP", "Hãy ra Sảnh Chính để ghé quán nhé.", 409)

    bld = next((b for b in data.world.buildings if b.name == building_name), None)
    if bld is None:
        raise GameError("UNKNOWN_BUILDING", "Không tìm thấy địa điểm này.", 404)

    s = data.world.tile_size
    door_x, door_y = (bld.x + bld.w / 2) * s, (bld.y + bld.h) * s
    if math.hypot(x - door_x, y - door_y) > data.shops.interact_reach_px + 24:
        raise GameError("TOO_FAR", f"Hãy đứng gần cửa {building_name} hơn nhé.", 409)

    spec = _BUILDING_SERVICES.get((building_name, action_id))
    if spec is None:
        raise GameError("UNKNOWN_ACTION", "Dịch vụ không tồn tại.", 422)

    now = clock.utcnow()
    sync_energy(character, now)
    cost = spec["cost"]
    if cost > 0:
        change_coins(character, -cost)

    msg = spec["msg"]
    if action_id == "lucky_spin":
        prize = random.choice([15, 25, 40, 60, 80])
        change_coins(character, prize)
        msg = f"🎁 Quay trúng hộp quà +{prize} xu và +15⚡!"

    character.energy = min(MAX_ENERGY, character.energy + spec["energy"])
    character.energy_updated_at = now
    if spec["exp"] > 0:
        add_character_exp(character, spec["exp"])

    db.commit()
    db.refresh(character)
    return character, msg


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
