"""Nghiệp vụ nhân vật: tạo nhân vật, đọc thông tin, lưu vị trí (có chống gian lận)."""
from __future__ import annotations

import math
import random
import re
import unicodedata
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Character, User
from app.schemas.character import CharacterOut, PositionResult
from app.services import clock, gear_service, vitals_service, wardrobe_service
from app.services.errors import GameError
from app.services.game_data import HOME_MAP, HUB_MAP, TOWN_MAPS, WorldConfig, get_game_data
from app.services.inventory_service import add_item, change_coins, remove_item
from app.services.movement import check_step
from app.services.progression import TOTAL, add_character_exp, get_skills, skills_summary, track_summary
from app.services.rate_limit import cooldowns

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
    vitals = vitals_service.snapshot(db, character)  # có thể đổi vị trí/xu nếu nhân vật vừa ngất
    return CharacterOut(
        id=character.id,
        name=character.name,
        hair_color=character.hair_color,
        shirt_color=character.shirt_color,
        gender=character.gender,
        body_type=character.body_type,
        hair_style=character.hair_style,
        outfit=character.outfit,
        look=character.look or {},
        avatar=character.avatar,
        map_id=character.map_id,
        x=character.pos_x,
        y=character.pos_y,
        teleport_ready_at=teleport_ready_at(character),
        coins=character.coins,
        level=character.level,
        exp=character.exp,
        exp_to_next=leveling.exp_to_next(character.level),
        energy=int(vitals["stamina"]),
        vitals=vitals,
        rod_level=character.rod_level,
        rod_name=data.fish.rod(character.rod_level).name,
        gear=gear_service.view(db, character),
        total=track_summary(TOTAL, character.level, character.exp),
        skills=skills_summary(db, character.id),
    )


def teleport_ready_at(character: Character) -> str | None:
    """Lúc hết hồi chiêu dịch chuyển; None nếu chưa dịch chuyển lần nào."""
    if character.teleported_at is None:
        return None
    return (character.teleported_at + timedelta(seconds=get_game_data().travel.teleport.cooldown_seconds)).isoformat() + "Z"


def map_of(character: Character) -> WorldConfig:
    """Bản đồ nhân vật đang đứng: Sảnh chính (hub), thành phố (city) hoặc đảo riêng (home)."""
    data = get_game_data()
    return data.map(character.map_id) or data.home


def get_character(db: Session, user: User) -> Character:
    character = db.scalar(select(Character).where(Character.user_id == user.id))
    if character is None:
        raise GameError("NO_CHARACTER", "Bạn chưa tạo nhân vật.", 404)
    settle_place(db, character)
    return character


def settle_place(db: Session, character: Character) -> None:
    """Đảm bảo chỗ đang lưu còn đứng được: chuyến ra khơi đã hết thì về cảng, bản đồ vừa đổi thì về điểm đến của khu đó."""
    data = get_game_data()
    if data.zones.is_sea(character.map_id):
        from app.services.sea_service import settle_trip

        settle_trip(db, character)
    world = data.map(character.map_id)
    if world is not None and world.is_walkable(character.pos_x, character.pos_y):
        return
    # Ở Sảnh và đảo nhà thì đứng lại trước cửa nhà, các khu khác thì ở trạm / chỗ thả thuyền
    away = world is not None and character.map_id not in (HOME_MAP, HUB_MAP)
    safe = world.arrival if away else data.home.spawn
    character.map_id = character.map_id if away else HOME_MAP
    character.pos_x, character.pos_y = safe.x, safe.y
    character.pos_updated_at = clock.utcnow()
    db.commit()


def validate_look(look: dict[str, str]) -> dict[str, str]:
    """Chỉ nhận nhóm và lựa chọn có trong data/character.json → look_options."""
    groups = get_game_data().character.look_options
    for key, value in look.items():
        if key not in groups or value not in groups[key].id_set:
            raise GameError("INVALID_LOOK", "Lựa chọn ngoại hình không hợp lệ.", 422, details={"field": key[:32]})
    return dict(look)


def _validate_clothes(hair_style: str, outfit: str) -> tuple[str, str]:
    cfg = get_game_data().character
    style, clothes = hair_style.lower(), outfit.lower()
    if style not in cfg.hair_style_id_set:
        raise GameError("INVALID_HAIR_STYLE", "Kiểu tóc không hợp lệ.", 422)
    if clothes not in cfg.outfit_id_set:
        raise GameError("INVALID_OUTFIT", "Trang phục không hợp lệ.", 422)
    return style, clothes


def _check_one_piece(outfit: str, look: dict[str, str]) -> None:
    if "bottom" in look and get_game_data().character.is_one_piece(outfit):
        raise GameError("SLOT_CONFLICT", "Đồ một mảnh chiếm cả chỗ áo và quần, không mặc cùng quần/váy được.", 422)


def create_character(
    db: Session,
    user: User,
    name: str,
    hair_color: str,
    shirt_color: str,
    gender: str = "neutral",
    body_type: str = "normal",
    hair_style: str = "classic",
    outfit: str = "tee",
    look: dict[str, str] | None = None,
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
    style, clothes = _validate_clothes(hair_style, outfit)
    clean_look = validate_look(look or {})
    _check_one_piece(clothes, clean_look)
    for slot, choice in cfg.worn(clean_gender, style, clothes, clean_look).items():
        if cfg.wear_option(slot, choice).shop_only:
            raise GameError("SHOP_ONLY", "Món này phải mua ở tiệm, chưa chọn được lúc tạo nhân vật.", 422)
        if not cfg.wear_option(slot, choice).suits(clean_gender):
            raise GameError("WRONG_GENDER", "Món này không có cho giới tính đã chọn.", 422, details={"field": slot})
    for key, choice in clean_look.items():
        if not next(o for o in cfg.look_options[key].options if o.id == choice).suits(clean_gender):
            raise GameError("WRONG_GENDER", "Món này không có cho giới tính đã chọn.", 422, details={"field": key})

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
        hair_style=style,
        outfit=clothes,
        look=clean_look,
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
        for level in range(1, cfg.starting_rod_level + 1):
            gear_service.grant_rod(db, character.id, level)
        # Quà khởi đầu: vài túi hạt giống và mồi câu
        for code, qty in cfg.starting_items.items():
            add_item(db, character.id, code, qty)
        # Bộ đồ chọn lúc tạo nhân vật là quà: vào tủ luôn
        wardrobe_service.grant_worn(db, character)
        get_skills(db, character.id)
        from app.services.house_service import ensure_house

        ensure_house(db, character)  # căn nhà trên đảo riêng, có sẵn nội thất cơ bản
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


def rest_character(db: Session, user: User, mode: str) -> dict[str, Any]:
    """Ngồi nghỉ / ngủ trên giường / đứng dậy. Thể lực hồi dần trong lúc nghỉ."""
    return vitals_service.rest(db, get_character(db, user), mode)


def eat_item(db: Session, user: User, item_code: str) -> tuple[Character, str, int, int]:
    """Ăn nông sản trong túi đồ để hồi thể lực (món ấm còn giúp đỡ bệnh)."""
    data = get_game_data()
    item = data.items.get(item_code)
    if item is None or item.category != "crop":
        raise GameError("NOT_EDIBLE", "Món này không ăn được đâu.", 422)
    character = get_character(db, user)
    food = data.vitals.food
    gained = vitals_service.refresh(
        db, character, min(food.max, food.base + item.sell_price * food.per_price), f"crop:{item.ref_id}"
    )
    remaining = remove_item(db, character.id, item_code, 1)
    db.commit()
    return character, item.name, gained, remaining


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
    ("Khách Sạn Mây", "hot_bath"): {"cost": 25, "energy": 20, "exp": 2, "msg": "Ngâm bồn nước nóng ấm hết cả người! Người khô ráo, ấm áp (+20⚡, +2 EXP)"},
    ("Tiệm Hoa", "bouquet"): {"cost": 35, "energy": 25, "exp": 4, "msg": "Hương hoa đồng nội giúp tinh thần phơi phới! (+25⚡, +4 EXP)"},
    ("Tiệm Thú Cưng", "pet_cat"): {"cost": 0, "energy": 10, "exp": 1, "msg": "Mèo Mây kêu meo meo thích thú! (+10⚡, +1 EXP)"},
    ("Tiệm Thú Cưng", "treat_pet"): {"cost": 20, "energy": 25, "exp": 3, "msg": "Các bé thú cưng vui sướng quấn quýt bên bạn! (+25⚡, +3 EXP)"},
    ("Lò Rèn", "polish_rod"): {"cost": 30, "energy": 15, "exp": 5, "msg": "Đã đánh bóng cần câu sáng bóng! (+15⚡, +5 EXP)"},
    ("Tiệm Sách", "read_guide"): {"cost": 0, "energy": 5, "exp": 2, "msg": "Đọc sách bổ ích giúp bạn mở mang kiến thức đảo! (+5⚡, +2 EXP)"},
    ("Quán Gió Biển", "fish_soup"): {"cost": 45, "energy": 50, "exp": 4, "msg": "Súp cá nóng hổi, ấm cả người! (+50⚡, +4 EXP)"},
    ("Quán Gió Biển", "sea_coffee"): {"cost": 20, "energy": 22, "exp": 2, "msg": "Cà phê muối thơm lừng, tỉnh cả ngủ! (+22⚡, +2 EXP)"},
    ("Tiệm Đồ Chơi", "lucky_spin"): {"cost": 30, "energy": 15, "exp": 3, "msg": "Quay hộp quà may mắn!"},
}


# Hộp quà may mắn: (xu, trọng số). Trung bình ~25 xu < giá vé 30 xu nên quay liên tục không "in" được tiền
_LUCKY_PRIZES = ((15, 50), (25, 28), (40, 14), (60, 6), (80, 2))


def visit_building(
    db: Session, user: User, building_name: str, action_id: str, x: float, y: float
) -> tuple[Character, str]:
    """Dùng dịch vụ tại các quán ở Sảnh chính và cảng. Vị trí được server kiểm tra như mọi hành động khác."""
    from app.services.interaction import begin_action

    data = get_game_data()
    place, door = next(((m, d) for m in TOWN_MAPS if (d := data.maps[m].building_door(building_name))), (HUB_MAP, None))
    if door is None:
        raise GameError("UNKNOWN_BUILDING", "Không tìm thấy địa điểm này.", 404)
    spec = _BUILDING_SERVICES.get((building_name, action_id))
    if spec is None:
        raise GameError("UNKNOWN_ACTION", "Dịch vụ không tồn tại.", 422)

    ctx = begin_action(db, user, x, y, cooldown="shop", map_id=place)
    character = ctx.character
    if math.hypot(character.pos_x - door[0], character.pos_y - door[1]) > data.shops.interact_reach_px + 24:
        raise GameError("TOO_FAR", f"Hãy đứng gần cửa {building_name} hơn nhé.", 409)

    vitals_service.refresh(db, character, spec["energy"], f"service:{building_name}:{action_id}")
    cost = spec["cost"]
    if cost > 0:
        change_coins(db, character, -cost, "building_service", ref=f"{building_name}:{action_id}")
    else:
        # Dịch vụ miễn phí có thời gian chờ riêng để không bấm liên tục lấy EXP
        try:
            cooldowns.hit("building_free", character.id)
        except GameError as exc:
            wait = math.ceil(exc.details.get("retry_after", 1))
            raise GameError("SERVICE_RESTING", f"Vừa dùng xong mà, quay lại sau {wait} giây nhé!", 429) from exc

    msg = spec["msg"]
    if action_id == "lucky_spin":
        prize = random.choices([p for p, _ in _LUCKY_PRIZES], weights=[w for _, w in _LUCKY_PRIZES])[0]
        change_coins(db, character, prize, "lucky_spin")
        msg = f"🎁 Quay trúng hộp quà +{prize} xu và +15⚡!"

    if spec["exp"] > 0:
        add_character_exp(character, spec["exp"])

    db.commit()
    db.refresh(character)
    return character, msg


def apply_move(character: Character, x: float, y: float, now: datetime) -> None:
    character.pos_x = round(x, 2)
    character.pos_y = round(y, 2)
    character.pos_updated_at = now


def save_position(db: Session, user: User, x: float, y: float, ready_at: str | None = None) -> PositionResult:
    """Kiểm tra và lưu vị trí mới. Nếu từ chối, trả về vị trí hợp lệ cuối cùng để client kéo nhân vật về."""
    cooldown = get_game_data().actions.cooldowns_seconds["position_save"]
    character = get_character(db, user)
    if ready_at != teleport_ready_at(character):
        raise GameError("STALE_POSITION", "Vị trí này là của trước lúc dịch chuyển.", 409)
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
