"""Trang cá nhân người chơi: xem trang của mình, xem trang người khác, chỉnh sửa.

Người khác chỉ nhận thông tin công khai: không có tên đăng nhập, xu, sức khỏe, vị trí, exp.
Phần chủ trang đã ẩn thì server không gửi đi, client chỉ biết là "đang ẩn".
"""
from __future__ import annotations

from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models import Achievement, Character, CharacterProfile, CollectionEntry, Friendship, House, PondFish, QuestProgress, User
from app.services import character_service, house_service
from app.services.chat_filter import clean_text, filter_text
from app.services.errors import GameError
from app.services.game_data import get_game_data
from app.services.inventory_service import lock_character
from app.services.progression import TOTAL, skills_summary, track_summary

# Bộ đếm được công khai. Không có coins_earned: tiền bạc là chuyện riêng
PUBLIC_STATS = ("fish_caught", "fish_legendary", "crop_harvested", "quests_claimed")


def _text(raw: str, max_length: int, label: str) -> str:
    """Làm sạch và kiểm tra một ô chữ. Có từ cấm thì từ chối để người chơi tự sửa, không âm thầm thay bằng ***."""
    chat = get_game_data().realtime.chat
    text = clean_text(" ".join(raw.split()), max_length + 1)  # xuống dòng thành dấu cách trước khi bỏ ký tự điều khiển
    if len(text) > max_length:
        raise GameError("TEXT_TOO_LONG", f"{label} dài tối đa {max_length} ký tự nhé.", 422)
    if filter_text(text, chat.banned_words, "")[1]:
        raise GameError("BAD_TEXT", f"{label} có từ chưa phù hợp, bạn sửa lại giúp nhé.", 422)
    return text


# ---------- Đọc dữ liệu đã có ----------
def _stats(db: Session, character: Character) -> dict[str, Any]:
    data = get_game_data()
    counters = {r.stat_key: r.value for r in db.scalars(
        select(QuestProgress).where(QuestProgress.character_id == character.id, QuestProgress.stat_key.in_(PUBLIC_STATS)))}

    def count(model: type, *where: Any) -> int:
        return db.scalar(select(func.count()).select_from(model).where(*where)) or 0

    house = db.scalar(select(House).where(House.owner_id == character.id).order_by(House.id))
    return {
        **{key: counters.get(key, 0) for key in PUBLIC_STATS},
        "fish_species": count(CollectionEntry, CollectionEntry.character_id == character.id),
        "fish_total": len(data.fish.fish),
        "friends": count(Friendship, Friendship.status == "accepted",
                         or_(Friendship.requester_id == character.id, Friendship.addressee_id == character.id)),
        "pond_fish": count(PondFish, PondFish.character_id == character.id),
        "pond_capacity": data.pond.capacity(character.pond_level),
        "house": {"name": data.housing.template(house.template_id).name, "beauty": house.beauty_score} if house else None,
    }


def _unlocked(db: Session, character_id: int) -> dict[str, str]:
    rows = db.scalars(select(Achievement).where(Achievement.character_id == character_id))
    return {a.achievement_id: a.unlocked_at.isoformat() + "Z" for a in rows}


def _showcase_items(db: Session, character_id: int, unlocked: dict[str, str]) -> dict[str, dict[str, Any]]:
    """Mọi món có thể khoe: thành tựu đã mở và cá đã câu được (theo thứ tự trong data/)."""
    data = get_game_data()
    caught = {e.fish_id: e for e in db.scalars(select(CollectionEntry).where(CollectionEntry.character_id == character_id))}
    out = {f"ach:{a.id}": {"kind": "achievement", "name": a.name, "icon": a.icon, "note": a.description}
           for a in data.achievements.achievements if a.id in unlocked}
    for f in data.fish.fish:
        if entry := caught.get(f.id):
            out[f"fish:{f.id}"] = {"kind": "fish", "name": f.name, "fish_id": f.id, "color": f.color, "rarity": f.rarity,
                                   "note": f"Đã câu {entry.count} · kỷ lục {entry.best_size:g} cm"}
    return {code: {"code": code, **item} for code, item in out.items()}


def _relation(db: Session, viewer_id: int, target_id: int) -> dict[str, Any]:
    if viewer_id == target_id:
        return {"state": "self", "request_id": None}
    f = db.scalar(select(Friendship).where(or_(
        (Friendship.requester_id == viewer_id) & (Friendship.addressee_id == target_id),
        (Friendship.requester_id == target_id) & (Friendship.addressee_id == viewer_id))))
    if f is None:
        return {"state": "none", "request_id": None}
    state = "friend" if f.status == "accepted" else "outgoing" if f.requester_id == viewer_id else "incoming"
    return {"state": state, "request_id": f.id}


def _view(db: Session, character: Character, viewer_id: int, own: bool) -> dict[str, Any]:
    from app.websocket.hub import hub

    data = get_game_data()
    cfg = data.profile
    row = db.get(CharacterProfile, character.id)
    hidden = list(row.hidden) if row else []

    def shown(section: str) -> bool:
        return own or section not in hidden

    unlocked = _unlocked(db, character.id)
    items = _showcase_items(db, character.id, unlocked)
    peer = hub.peers.get(character.id)
    theme, pattern = (row.theme, row.pattern) if row else ("", "")
    out: dict[str, Any] = {
        "character": {
            "id": character.id, "name": character.name, "level": character.level,
            "hair_color": character.hair_color, "shirt_color": character.shirt_color,
            "gender": character.gender, "body_type": character.body_type,
            "hair_style": character.hair_style, "outfit": character.outfit, "look": character.look or {},
            "avatar": character.avatar,
        },
        "joined_at": character.created_at.isoformat() + "Z",
        "online": peer is not None,
        "zone": peer.room_name if peer else None,
        "status": row.status if row else "",
        "bio": row.bio if row else "",
        # Màu/nền đã gỡ khỏi data/ thì quay về mặc định
        "theme": theme if theme in cfg.theme_ids else cfg.default_theme,
        "pattern": pattern if pattern in cfg.pattern_ids else cfg.default_pattern,
        "showcase": [items[code] for code in (row.showcase if row else []) if code in items],
        "hidden": hidden,
        "stats": _stats(db, character) if shown("stats") else None,
        "total": track_summary(TOTAL, character.level, character.exp) if shown("skills") else None,
        "skills": skills_summary(db, character.id) if shown("skills") else None,
        "achievements": {
            "total": len(data.achievements.achievements),
            "unlocked": [{"id": a.id, "name": a.name, "description": a.description, "icon": a.icon, "unlocked_at": unlocked[a.id]}
                         for a in data.achievements.achievements if a.id in unlocked],
        } if shown("achievements") else None,
        "relation": _relation(db, viewer_id, character.id),
        "house": house_service.visit_info(db, viewer_id, character.id),
    }
    if own:
        out["exp"] = {"value": character.exp, "to_next": data.leveling.exp_to_next(character.level)}
        out["showcase_options"] = list(items.values())
    return out


# ---------- API nghiệp vụ ----------
def my_profile(db: Session, user: User) -> dict[str, Any]:
    me = character_service.get_character(db, user)
    return _view(db, me, me.id, own=True)


def public_profile(db: Session, user: User, character_id: int) -> dict[str, Any]:
    """Trang của một người như người khác nhìn thấy (gọi với id của chính mình để xem thử)."""
    me = character_service.get_character(db, user)
    target = db.get(Character, character_id)
    if target is None or not target.user.is_active:
        raise GameError("NOT_FOUND", "Không tìm thấy cư dân này.", 404)
    return _view(db, target, me.id, own=False)


def update_profile(db: Session, user: User, *, status: str, bio: str, theme: str, pattern: str,
                   showcase: list[str], hidden: list[str]) -> dict[str, Any]:
    cfg = get_game_data().profile
    me = character_service.get_character(db, user)
    values = {"status": _text(status, cfg.status_max_length, "Trạng thái"), "bio": _text(bio, cfg.bio_max_length, "Lời giới thiệu")}
    if theme not in cfg.theme_ids or pattern not in cfg.pattern_ids:
        raise GameError("INVALID_STYLE", "Màu hoặc nền thẻ không hợp lệ.", 422)
    picks = list(dict.fromkeys(showcase))
    if len(picks) > cfg.showcase_slots:
        raise GameError("SHOWCASE_FULL", f"Chỉ khoe được {cfg.showcase_slots} món thôi nhé.", 422)
    lock_character(db, me.id)  # hai lần lưu cùng lúc không tạo trùng dòng
    options = _showcase_items(db, me.id, _unlocked(db, me.id))
    if any(code not in options for code in picks):
        raise GameError("SHOWCASE_LOCKED", "Bạn chưa có món này để khoe.", 422)
    row = db.get(CharacterProfile, me.id)
    if row is None:
        row = CharacterProfile(character_id=me.id)
        db.add(row)
    values |= {"theme": theme, "pattern": pattern, "showcase": picks, "hidden": sorted(set(hidden))}
    for key, value in values.items():
        setattr(row, key, value)
    db.commit()
    return _view(db, me, me.id, own=True)
