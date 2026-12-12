"""Ao cá ở đảo nhà: thả cá từ túi, vớt về túi, cho ăn, đặt tên, nâng ao.

Cá lớn dần theo số giờ được no (mỗi lần cho ăn no data/pond.json → fed_hours giờ, tính theo giờ server).
Cá đói chỉ ngừng lớn. Đường bơi của cá do từng máy người chơi tự vẽ, server không biết và không cần biết.
"""
from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.models import Character, PondFish, User
from app.services import character_service, clock
from app.services.chat_filter import clean_text, filter_text
from app.services.environment import game_clock
from app.services.errors import GameError
from app.services.fishing_service import find_fishing_location
from app.services.game_data import BIG_FISH, HOME_MAP, get_game_data
from app.services.interaction import begin_action
from app.services.inventory_service import add_item, change_coins, lock_character, remove_item

SMALL_FISH = "fish_"


# ---------- Hàm thuần ----------
def grown_hours(fish: PondFish, now: datetime) -> float:
    """Tổng số giờ cá được no tới lúc này (không vượt mức cần để lớn hết cỡ)."""
    cfg = get_game_data().pond
    since_fed = 0.0
    if fish.fed_at is not None:
        since_fed = min(max(0.0, (now - fish.fed_at).total_seconds() / 3600), cfg.fed_hours)
    return min(fish.grown_hours + since_fed, cfg.sizes[-1].after_fed_hours)


def is_hungry(fish: PondFish, now: datetime) -> bool:
    return fish.fed_at is None or (now - fish.fed_at).total_seconds() >= get_game_data().pond.fed_hours * 3600


def can_feed(fish: PondFish, now: datetime) -> bool:
    """Mỗi ngày (theo lịch trong game) một con chỉ ăn một lần."""
    env = get_game_data().environment
    return fish.fed_at is None or game_clock(fish.fed_at, env).day < game_clock(now, env).day


def size_index(hours: float) -> int:
    return max(i for i, s in enumerate(get_game_data().pond.sizes) if hours >= s.after_fed_hours)


def is_full_grown(fish: PondFish, now: datetime) -> bool:
    return size_index(grown_hours(fish, now)) == len(get_game_data().pond.sizes) - 1


# ---------- Xem ao ----------
def _fish_of(db: Session, character_id: int) -> list[PondFish]:
    return list(db.scalars(select(PondFish).where(PondFish.character_id == character_id).order_by(PondFish.id)))


def _fish_view(fish: PondFish, now: datetime) -> dict[str, Any] | None:
    data = get_game_data()
    definition = data.fish.fish_by_id().get(fish.fish_id)
    if definition is None:  # loài đã gỡ khỏi data/
        return None
    hours = grown_hours(fish, now)
    size = size_index(hours)
    sizes = data.pond.sizes
    return {
        "id": fish.id,
        "fish_id": fish.fish_id,
        "name": definition.name,
        "nickname": fish.nickname,
        "rarity": definition.rarity,
        "size": size,
        "size_name": sizes[size].name,
        "growth": round(hours / sizes[-1].after_fed_hours, 3),
        "hungry": is_hungry(fish, now),
    }


def view(db: Session, character: Character) -> dict[str, Any]:
    cfg = get_game_data().pond
    now = clock.utcnow()
    rows = _fish_of(db, character.id)
    level = character.pond_level
    nxt = cfg.levels[level] if level < len(cfg.levels) else None
    return {
        "level": level,
        "capacity": cfg.capacity(level),
        "next": {"level": nxt.level, "capacity": nxt.capacity, "price": nxt.price} if nxt else None,
        "can_feed": any(can_feed(f, now) for f in rows),
        "fish": [v for f in rows if (v := _fish_view(f, now))],
    }


def my_pond(db: Session, user: User) -> dict[str, Any]:
    return view(db, character_service.get_character(db, user))


# ---------- Thao tác ----------
def _at_pond(db: Session, user: User, x: float, y: float) -> tuple[Character, datetime]:
    """Khóa nhân vật và kiểm tra đang đứng cạnh ao trên đảo nhà của mình."""
    data = get_game_data()
    ctx = begin_action(db, user, x, y, cooldown="pond", map_id=HOME_MAP)
    if find_fishing_location(data.home, data.fish, ctx.character.pos_x, ctx.character.pos_y) != "lake":
        raise GameError("NOT_NEAR_POND", "Hãy lại gần ao cá trên đảo nhà nhé.", 409)
    lock_character(db, ctx.character.id)
    db.refresh(ctx.character, ["coins", "pond_level"])
    return ctx.character, ctx.now


def _own(db: Session, character_id: int, pond_fish_id: int) -> PondFish:
    fish = db.get(PondFish, pond_fish_id, populate_existing=True)
    if fish is None:
        raise GameError("FISH_NOT_FOUND", "Con cá này không còn trong ao nữa.", 404)
    if fish.character_id != character_id:
        raise GameError("NOT_YOUR_POND", "Đây là cá của người khác, bạn chỉ ngắm được thôi nhé.", 403)
    return fish


def release(db: Session, user: User, x: float, y: float, item_code: str) -> dict[str, Any]:
    """Thả một con cá trong túi vào ao. Thả được từ bất cứ đâu để câu xong là gửi cá về ao luôn."""
    data = get_game_data()
    item = data.items.get(item_code)
    if item is None or item.category != "fish":
        raise GameError("NOT_A_FISH", "Chỉ thả được cá vào ao thôi nhé.", 422)
    ctx = begin_action(db, user, x, y, cooldown="pond")
    character = ctx.character
    lock_character(db, character.id)
    db.refresh(character, ["pond_level"])
    count = db.scalar(select(func.count()).select_from(PondFish).where(PondFish.character_id == character.id)) or 0
    if count >= data.pond.capacity(character.pond_level):
        raise GameError("POND_FULL", f"Ao đã đủ {count} con rồi. Vớt bớt hoặc nâng cấp ao nhé.", 409)
    left = remove_item(db, character.id, item_code, 1)
    grown = data.pond.sizes[-1].after_fed_hours if item_code.startswith(BIG_FISH) else 0
    fish = PondFish(character_id=character.id, fish_id=item.ref_id, grown_hours=grown, released_at=ctx.now)
    db.add(fish)
    db.commit()
    return {
        "message": f"Đã thả {item.name} vào ao." if character.map_id == HOME_MAP else f"{item.name} đã được gửi về ao nhà.",
        "fish_added": fish.id,
        "inventory": [{"item_code": item_code, "quantity": left}],
        "pond": view(db, character),
    }


def take(db: Session, user: User, x: float, y: float, pond_fish_id: int) -> dict[str, Any]:
    """Vớt cá về túi. Cá lớn thành món "cá lớn" bán được giá hơn; cá chưa lớn thì về lại cá thường."""
    character, now = _at_pond(db, user, x, y)
    fish = _own(db, character.id, pond_fish_id)
    code = (BIG_FISH if is_full_grown(fish, now) else SMALL_FISH) + fish.fish_id
    quantity = add_item(db, character.id, code, 1)  # túi đầy thì báo lỗi, cá vẫn ở trong ao
    if db.execute(delete(PondFish).where(PondFish.id == fish.id, PondFish.character_id == character.id)).rowcount != 1:
        raise GameError("FISH_NOT_FOUND", "Con cá này không còn trong ao nữa.", 404)
    db.commit()
    return {
        "message": f"Đã vớt {get_game_data().items[code].name} về túi.",
        "inventory": [{"item_code": code, "quantity": quantity}],
        "pond": view(db, character),
    }


def feed(db: Session, user: User, x: float, y: float) -> dict[str, Any]:
    """Rải thức ăn cho cả ao: con nào hôm nay chưa ăn thì ăn."""
    character, now = _at_pond(db, user, x, y)
    rows = _fish_of(db, character.id)
    if not rows:
        raise GameError("POND_EMPTY", "Ao chưa có con cá nào để cho ăn.", 409)
    eaters = [f for f in rows if can_feed(f, now)]
    if not eaters:
        raise GameError("ALREADY_FED", "Hôm nay cả đàn đã no rồi, mai lại cho ăn nhé.", 409)
    for f in eaters:
        f.grown_hours = grown_hours(f, now)  # chốt phần đã lớn rồi mới tính lượt no mới
        f.fed_at = now
    db.commit()
    return {"message": f"Đã cho {len(eaters)} con cá ăn no.", "pond": view(db, character)}


def rename(db: Session, user: User, pond_fish_id: int, name: str) -> dict[str, Any]:
    data = get_game_data()
    character = character_service.get_character(db, user)
    fish = _own(db, character.id, pond_fish_id)
    chat = data.realtime.chat
    cleaned = clean_text(name, data.pond.nickname_max_length)
    if cleaned and filter_text(cleaned, chat.banned_words, "")[1]:
        raise GameError("BAD_NAME", "Tên này không phù hợp, bạn chọn tên khác nhé.", 422)
    fish.nickname = cleaned or None
    db.commit()
    return {"message": f"Từ giờ bé tên là {cleaned}." if cleaned else "Đã bỏ tên riêng.", "pond": view(db, character)}


def upgrade(db: Session, user: User, x: float, y: float, level: int) -> dict[str, Any]:
    """Nâng ao lên `level`. Client nói rõ muốn lên cấp nào, nên bấm trùng không bị trừ xu hai lần."""
    cfg = get_game_data().pond
    character, _ = _at_pond(db, user, x, y)
    if character.pond_level >= len(cfg.levels):
        raise GameError("POND_MAX", "Ao của bạn đã rộng nhất rồi!", 409)
    if level != character.pond_level + 1:
        raise GameError("POND_LEVEL_CHANGED", "Ao đã được nâng cấp rồi.", 409)
    nxt = cfg.levels[character.pond_level]
    change_coins(db, character, -nxt.price, "pond_upgrade", ref=str(nxt.level))
    character.pond_level = nxt.level
    db.commit()
    return {"message": f"Ao rộng hơn rồi, chứa được {nxt.capacity} con!", "pond": view(db, character)}
