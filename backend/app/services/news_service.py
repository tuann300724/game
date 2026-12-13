"""Thông báo và hộp quà: admin đăng/tặng, người chơi đọc/nhận. Quà nằm trong hộp tới khi người chơi bấm nhận."""
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models import Announcement, Character, Gift, User
from app.services import character_service, clock, house_service, inventory_service, wardrobe_service
from app.services.errors import GameError
from app.services.game_data import DYE_PREFIX, get_game_data

KINDS = {"info": "Thông báo", "event": "Sự kiện", "update": "Cập nhật"}
LIST_LIMIT = 30
_GENDERS = {"male": " (nam)", "female": " (nữ)"}


# ---------- Món tặng được ----------
def gift_catalog() -> dict[str, dict[str, Any]]:
    """"<loại>:<mã>" → món tặng được: đồ trong túi, nội thất, quần áo (tóc và màu nhuộm chỉ làm ở salon)."""
    data = get_game_data()
    out = {f"item:{i.code}": {"kind": "item", "code": i.code, "name": i.name, "group": i.category} for i in data.items.values()}
    out |= {f"furniture:{f.id}": {"kind": "furniture", "code": f.id, "name": f.name, "group": "furniture"} for f in data.furniture.items}
    out |= {f"wear:{code}": {"kind": "wear", "code": code, "name": o.name + _GENDERS.get(getattr(o, "gender", ""), ""), "group": "wear"}
            for code, o in data.wear.items() if not o.starter and not code.startswith((DYE_PREFIX, "hair_style:"))}
    return out


def _iso(at: datetime | None) -> str | None:
    return f"{at.isoformat()}Z" if at else None


def announcement_out(a: Announcement) -> dict[str, Any]:
    return {"id": a.id, "kind": a.kind, "kind_name": KINDS.get(a.kind, KINDS["info"]), "title": a.title, "body": a.body,
            "on_board": a.on_board, "in_chat": a.in_chat, "author": a.author,
            "created_at": _iso(a.created_at), "expires_at": _iso(a.expires_at)}


def gift_out(g: Gift) -> dict[str, Any]:
    names = gift_catalog()
    return {"id": g.id, "message": g.message, "coins": g.coins, "author": g.author,
            "items": [{**i, "name": names.get(f"{i['kind']}:{i['code']}", {}).get("name", i["code"])} for i in g.items],
            "created_at": _iso(g.created_at), "claimed_at": _iso(g.claimed_at)}


# ---------- Người chơi ----------
def active_announcements(db: Session) -> list[dict[str, Any]]:
    rows = db.scalars(select(Announcement)
                      .where(or_(Announcement.expires_at.is_(None), Announcement.expires_at > clock.utcnow()))
                      .order_by(Announcement.id.desc()).limit(LIST_LIMIT))
    return [announcement_out(a) for a in rows]


def my_news(db: Session, user: User) -> dict[str, Any]:
    character = character_service.get_character(db, user)
    gifts = db.scalars(select(Gift).where(Gift.character_id == character.id, Gift.claimed_at.is_(None)).order_by(Gift.id))
    return {"announcements": active_announcements(db), "gifts": [gift_out(g) for g in gifts]}


def claim(db: Session, user: User, gift_id: int) -> dict[str, Any]:
    """Nhận quà. Túi không đủ chỗ thì nhận phần vừa, phần còn lại nằm lại trong hộp."""
    character = character_service.get_character(db, user)
    inventory_service.lock_character(db, character.id)  # hai lần bấm cùng lúc chạy lần lượt, lần sau thấy quà đã nhận
    db.refresh(character)
    gift = db.scalar(select(Gift).where(Gift.id == gift_id, Gift.character_id == character.id)
                     .execution_options(populate_existing=True))
    if gift is None:
        raise GameError("GIFT_NOT_FOUND", "Không tìm thấy món quà này.", 404)
    if gift.claimed_at is not None:
        raise GameError("GIFT_CLAIMED", "Bạn đã nhận món quà này rồi.", 409)

    catalog = gift_catalog()
    got: list[str] = []
    left: list[dict[str, Any]] = []
    changes: list[dict[str, Any]] = []
    notes: list[str] = []
    if gift.coins:
        inventory_service.change_coins(db, character, gift.coins, "admin_gift", ref=f"gift:{gift.id}")
        got.append(f"{gift.coins:,} xu".replace(",", "."))
        gift.coins = 0
    furniture: dict[str, int] = {}
    for entry in gift.items:
        kind, code, qty = entry["kind"], entry["code"], entry["qty"]
        known = catalog.get(f"{kind}:{code}")
        if known is None:  # món đã gỡ khỏi data/
            continue
        if kind == "wear":
            if code in wardrobe_service.owned_codes(db, character.id):
                notes.append(f"{known['name']} đã có sẵn trong tủ đồ")
                continue
            wardrobe_service.grant(db, character.id, code)
            got.append(known["name"])
            continue
        if kind == "furniture":
            furniture[code] = qty
        else:
            take = min(qty, inventory_service.bag_room(db, character.id, code))
            if take < qty:
                left.append({**entry, "qty": qty - take})
            if take <= 0:
                continue
            changes.append({"item_code": code, "quantity": inventory_service.add_item(db, character.id, code, take)})
            qty = take
        got.append(f"{qty} {known['name']}")
    if left and not got:
        raise GameError("BAG_FULL", "Túi đầy rồi, dọn bớt rồi quay lại nhận quà nhé. Quà vẫn được giữ cho bạn.", 409)
    if furniture:
        house_service.add_to_storage(db, character.id, furniture)
    gift.items = left
    if not left:
        gift.claimed_at = clock.utcnow()
    db.commit()
    message = f"Đã nhận {', '.join(got)}." if got else "Đã mở quà."
    if notes:
        message += f" {'; '.join(notes)}."
    if left:
        message += " Túi hết chỗ, phần còn lại vẫn nằm trong hộp quà."
    return {"message": message, "inventory": changes, "character": character_service.to_out(db, character), **my_news(db, user)}


# ---------- Quản trị ----------
def post(db: Session, admin: User, kind: str, title: str, body: str, on_board: bool, in_chat: bool, days: int | None) -> Announcement:
    now = clock.utcnow()
    row = Announcement(kind=kind, title=title, body=body.strip(), on_board=on_board, in_chat=in_chat, author=admin.username,
                       created_at=now, expires_at=now + timedelta(days=days) if days else None)
    db.add(row)
    db.flush()
    return row


def check_gift_items(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Gộp món trùng và chặn mã không có thật."""
    catalog = gift_catalog()
    merged: dict[str, dict[str, Any]] = {}
    for i in items:
        key = f"{i['kind']}:{i['code']}"
        if key not in catalog:
            raise GameError("UNKNOWN_ITEM", f"Không có món '{i['code']}'.", 422)
        entry = merged.setdefault(key, {"kind": i["kind"], "code": i["code"], "qty": 0})
        entry["qty"] = 1 if i["kind"] == "wear" else entry["qty"] + i["qty"]
    return list(merged.values())


def gift_targets(db: Session, target: str) -> list[int]:
    """Mọi nhân vật của tài khoản không bị khóa; "online" thì chỉ người đang trong game."""
    from app.websocket.hub import hub

    ids = list(db.scalars(select(Character.id).join(User, User.id == Character.user_id).where(User.is_active.is_(True))))
    return [i for i in ids if i in hub.peers] if target == "online" else ids


def send_gift(db: Session, admin: User, character_ids: list[int], message: str, coins: int, items: list[dict[str, Any]]) -> None:
    now = clock.utcnow()
    db.add_all(Gift(character_id=cid, message=message.strip(), coins=coins, items=items, author=admin.username, created_at=now)
               for cid in character_ids)
