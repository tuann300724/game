"""Nghiệp vụ quản trị người dùng. Mọi thao tác thay đổi dữ liệu đều ghi vào bảng admin_audit."""
from __future__ import annotations

import logging
from datetime import timedelta
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models import AdminAudit, Announcement, Character, CurrencyTransaction, Gift, User
from app.services import avatar_service, inventory_service, leaderboard_service, news_service
from app.services.clock import utcnow
from app.services.errors import GameError
from app.services.game_data import get_game_data
from app.services.progression import TOTAL, apply_exp, get_skills, track_of
from app.services.security import hash_password
from app.services.verify_service import forget_devices

logger = logging.getLogger(__name__)


# ---------- Tạo / cấp quyền admin ----------
def ensure_admin(db: Session, username: str, password: str) -> tuple[User, bool]:
    """Tạo tài khoản admin nếu chưa có; có rồi thì chỉ bật quyền admin + mở khóa (KHÔNG đổi mật khẩu).

    Trả về (user, created).
    """
    name = username.strip().lower()
    if not name or not name.replace("_", "").isalnum() or not 3 <= len(name) <= 20:
        raise ValueError("Tên admin chỉ gồm chữ, số, dấu _ và dài 3–20 ký tự.")
    user = db.scalar(select(User).where(User.username == name))
    if user is None:
        if len(password) < 8:
            raise ValueError("Mật khẩu admin cần ít nhất 8 ký tự.")
        user = User(username=name, password_hash=hash_password(password), is_admin=True, is_active=True)
        db.add(user)
        db.commit()
        return user, True
    if not user.is_admin or not user.is_active:
        user.is_admin = True
        user.is_active = True
        db.commit()
    return user, False


def bootstrap_admin_from_env(db: Session, username: str, password: str) -> None:
    """Gọi lúc khởi động khi có ADMIN_USERNAME (+ ADMIN_PASSWORD). Lỗi cấu hình chỉ cảnh báo, không làm sập server."""
    if not username:
        return
    try:
        user, created = ensure_admin(db, username, password)
    except ValueError as exc:
        logger.warning("Không tạo được admin từ biến môi trường: %s", exc)
        return
    logger.info("%s tài khoản admin '%s'", "Đã tạo" if created else "Đã đảm bảo quyền cho", user.username)


# ---------- Đọc ----------
def _summary(user: User) -> dict[str, Any]:
    ch = user.character
    return {
        "id": user.id,
        "username": user.username,
        "is_active": user.is_active,
        "is_admin": user.is_admin,
        "created_at": user.created_at.isoformat(),
        "last_login_at": user.last_login_at.isoformat() if user.last_login_at else None,
        "character": None if ch is None else {
            "id": ch.id,
            "name": ch.name,
            "avatar": ch.avatar,
            "level": ch.level,
            "exp": ch.exp,
            "exp_to_next": get_game_data().leveling.exp_to_next(ch.level),
            "coins": ch.coins,
            "map_id": ch.map_id,
            "x": round(ch.pos_x, 1),
            "y": round(ch.pos_y, 1),
        },
    }


def stats(db: Session) -> dict[str, Any]:
    from app.websocket.hub import hub

    since = utcnow() - timedelta(days=1)
    return {
        "users": db.scalar(select(func.count(User.id))) or 0,
        "characters": db.scalar(select(func.count(Character.id))) or 0,
        "banned": db.scalar(select(func.count(User.id)).where(User.is_active.is_(False))) or 0,
        "admins": db.scalar(select(func.count(User.id)).where(User.is_admin.is_(True))) or 0,
        "new_24h": db.scalar(select(func.count(User.id)).where(User.created_at >= since)) or 0,
        "active_24h": db.scalar(select(func.count(User.id)).where(User.last_login_at >= since)) or 0,
        "online": len(hub.peers),
        "total_coins": db.scalar(select(func.coalesce(func.sum(Character.coins), 0))) or 0,
    }


def list_users(db: Session, q: str, status: str, page: int, size: int) -> dict[str, Any]:
    stmt = select(User).outerjoin(Character, Character.user_id == User.id)
    term = q.strip().lower()
    if term:
        # Thoát ký tự đại diện của LIKE để "_" trong tên tài khoản được tìm đúng nghĩa đen
        safe = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        like = f"%{safe}%"
        conds = [User.username.like(like, escape="\\"), func.lower(Character.name).like(like, escape="\\")]
        if term.isdigit():
            conds.append(User.id == int(term))
        stmt = stmt.where(or_(*conds))
    if status == "banned":
        stmt = stmt.where(User.is_active.is_(False))
    elif status == "active":
        stmt = stmt.where(User.is_active.is_(True))
    elif status == "admin":
        stmt = stmt.where(User.is_admin.is_(True))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.order_by(User.id.desc()).offset((page - 1) * size).limit(size)).all()
    return {"total": total, "page": page, "size": size, "users": [_summary(u) for u in rows]}


def _get_user(db: Session, user_id: int) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise GameError("USER_NOT_FOUND", "Không tìm thấy tài khoản.", 404)
    return user


def user_detail(db: Session, user_id: int) -> dict[str, Any]:
    user = _get_user(db, user_id)
    out = _summary(user)
    if user.character is not None:
        txs = db.scalars(
            select(CurrencyTransaction)
            .where(CurrencyTransaction.character_id == user.character.id)
            .order_by(CurrencyTransaction.id.desc())
            .limit(15)
        ).all()
        out["transactions"] = [
            {"delta": t.delta, "balance_after": t.balance_after, "reason": t.reason, "ref": t.ref,
             "created_at": t.created_at.isoformat()}
            for t in txs
        ]
        out["character"]["tracks"] = _tracks(db, user.character)
        out["gifts"] = [news_service.gift_out(g) for g in db.scalars(
            select(Gift).where(Gift.character_id == user.character.id, Gift.claimed_at.is_(None)).order_by(Gift.id.desc()).limit(15))]
    else:
        out["transactions"] = []
        out["gifts"] = []
    out["audit"] = [_audit_out(a) for a in db.scalars(
        select(AdminAudit).where(AdminAudit.target_user_id == user.id).order_by(AdminAudit.id.desc()).limit(15)
    ).all()]
    return out


def _tracks(db: Session, character: Character) -> list[dict[str, Any]]:
    """Cấp của cả ba loại kinh nghiệm."""
    data = get_game_data()
    skills = get_skills(db, character.id)
    rows = [(TOTAL, character, data.leveling)] + [(code, skills[code], data.skills) for code in data.skills.skills]
    return [{"code": code, "name": track_of(code).name, "icon": track_of(code).icon, "level": row.level, "exp": row.exp,
             "exp_to_next": curve.exp_to_next(row.level), "max_level": curve.max_level} for code, row, curve in rows]


def _audit_out(a: AdminAudit) -> dict[str, Any]:
    return {
        "id": a.id,
        "admin": a.admin_username,
        "action": a.action,
        "target_user_id": a.target_user_id,
        "target": a.target_username,
        "details": a.details,
        "created_at": a.created_at.isoformat(),
    }


def audit_log(db: Session, page: int, size: int) -> dict[str, Any]:
    total = db.scalar(select(func.count(AdminAudit.id))) or 0
    rows = db.scalars(select(AdminAudit).order_by(AdminAudit.id.desc()).offset((page - 1) * size).limit(size)).all()
    return {"total": total, "page": page, "size": size, "entries": [_audit_out(a) for a in rows]}


# ---------- Ghi (luôn kèm nhật ký) ----------
def _audit(db: Session, admin: User, action: str, target: User | None, details: dict[str, Any]) -> None:
    db.add(AdminAudit(
        admin_id=admin.id,
        admin_username=admin.username,
        action=action,
        target_user_id=target.id if target else None,
        target_username=target.username if target else None,
        details=details,
    ))


def _not_self(admin: User, target: User, message: str) -> None:
    if admin.id == target.id:
        raise GameError("CANNOT_TARGET_SELF", message, 409)


def _revoke(user: User) -> None:
    """Thu hồi mọi token đang có và ngắt kết nối realtime."""
    from app.websocket.hub import hub

    user.token_version += 1
    hub.kick_character_of_user(user.id)


def set_banned(db: Session, admin: User, user_id: int, banned: bool, reason: str) -> dict[str, Any]:
    target = _get_user(db, user_id)
    _not_self(admin, target, "Bạn không thể tự khóa tài khoản của mình.")
    target.is_active = not banned
    if banned:
        _revoke(target)
    _audit(db, admin, "ban" if banned else "unban", target, {"reason": reason})
    db.commit()
    return _summary(target)


def remove_avatar(db: Session, admin: User, user_id: int) -> dict[str, Any]:
    """Gỡ ảnh đại diện không phù hợp."""
    target = _get_user(db, user_id)
    if target.character is None or target.character.avatar is None:
        raise GameError("NO_AVATAR", "Người này không có ảnh đại diện.", 409)
    avatar_service.remove(db, target.character)
    _audit(db, admin, "remove_avatar", target, {})
    db.commit()
    return _summary(target)


def force_logout(db: Session, admin: User, user_id: int) -> dict[str, Any]:
    target = _get_user(db, user_id)
    _revoke(target)
    _audit(db, admin, "force_logout", target, {})
    db.commit()
    return _summary(target)


def set_admin(db: Session, admin: User, user_id: int, is_admin: bool) -> dict[str, Any]:
    target = _get_user(db, user_id)
    if not is_admin:
        _not_self(admin, target, "Bạn không thể tự gỡ quyền admin của mình.")
    target.is_admin = is_admin
    _audit(db, admin, "grant_admin" if is_admin else "revoke_admin", target, {})
    db.commit()
    return _summary(target)


def reset_password(db: Session, admin: User, user_id: int, new_password: str) -> dict[str, Any]:
    target = _get_user(db, user_id)
    target.password_hash = hash_password(new_password)
    _revoke(target)  # mật khẩu đổi → mọi phiên cũ hết hiệu lực
    forget_devices(db, target.id)
    _audit(db, admin, "reset_password", target, {})  # không bao giờ ghi mật khẩu vào nhật ký
    db.commit()
    return _summary(target)


def _locked_character(db: Session, target: User) -> Character:
    """Khóa dòng nhân vật để không đè lên giao dịch đang diễn ra của người chơi."""
    character = target.character
    if character is None:
        raise GameError("NO_CHARACTER", "Tài khoản này chưa tạo nhân vật.", 409)
    inventory_service.lock_character(db, character.id)
    db.refresh(character)
    return character


def _changed(character: Character) -> None:
    """Số liệu của người chơi vừa bị sửa: làm mới bảng xếp hạng và báo máy đang mở tải lại nhân vật."""
    from app.websocket.hub import hub

    leaderboard_service.clear_cache()
    hub.push({"type": "profile"}, {character.id})


def adjust_coins(db: Session, admin: User, user_id: int, delta: int, reason: str) -> dict[str, Any]:
    target = _get_user(db, user_id)
    character = _locked_character(db, target)
    balance = inventory_service.change_coins(db, character, delta, "admin_adjust", ref=f"admin:{admin.username}")
    _audit(db, admin, "adjust_coins", target, {"delta": delta, "balance_after": balance, "reason": reason})
    db.commit()
    _changed(character)
    return _summary(target)


def _track_row(db: Session, character: Character, track: str) -> tuple[Any, Any]:
    """(dòng giữ level/exp, đường cong) của kinh nghiệm Tổng hoặc một kỹ năng."""
    data = get_game_data()
    if track == TOTAL:
        return character, data.leveling
    if track not in data.skills.skills:
        raise GameError("VALIDATION_ERROR", "Không có loại kinh nghiệm này.", 422)
    row = get_skills(db, character.id)[track]
    db.flush()
    return row, data.skills


def adjust_exp(db: Session, admin: User, user_id: int, delta: int, reason: str, track: str = TOTAL) -> dict[str, Any]:
    """Cộng kinh nghiệm (tự lên cấp theo đường cong) hoặc trừ trong cấp hiện tại (không tụt cấp)."""
    target = _get_user(db, user_id)
    character = _locked_character(db, target)
    row, curve = _track_row(db, character, track)
    before = row.level
    if delta > 0:
        row.level, row.exp = apply_exp(row.level, row.exp, delta, curve)
    else:
        row.exp = max(0, row.exp + delta)
    _audit(db, admin, "adjust_exp", target, {
        "delta": delta, "reason": reason, "track": track_of(track).name,
        "level_before": before, "level_after": row.level, "exp_after": row.exp,
    })
    db.commit()
    _changed(character)
    return _summary(target)


def set_level(db: Session, admin: User, user_id: int, level: int, reason: str, track: str = TOTAL) -> dict[str, Any]:
    """Đặt thẳng cấp của một loại kinh nghiệm (kinh nghiệm trong cấp về 0)."""
    target = _get_user(db, user_id)
    character = _locked_character(db, target)
    row, curve = _track_row(db, character, track)
    if not 1 <= level <= curve.max_level:
        raise GameError("VALIDATION_ERROR", f"Cấp phải từ 1 đến {curve.max_level}.", 422)
    before = row.level
    row.level, row.exp = level, 0
    _audit(db, admin, "set_level", target, {
        "reason": reason, "track": track_of(track).name, "level_before": before, "level_after": level,
    })
    db.commit()
    _changed(character)
    return _summary(target)


# ---------- Quà và thông báo ----------
def _gift_note(message: str, coins: int, items: list[dict[str, Any]]) -> dict[str, Any]:
    names = news_service.gift_catalog()
    return {"reason": message, "coins": coins,
            "items": [f"{i['qty']} {names[i['kind'] + ':' + i['code']]['name']}" for i in items]}


def gift_user(db: Session, admin: User, user_id: int, message: str, coins: int, items: list[dict[str, Any]]) -> dict[str, Any]:
    from app.websocket.hub import hub

    target = _get_user(db, user_id)
    if target.character is None:
        raise GameError("NO_CHARACTER", "Tài khoản này chưa tạo nhân vật.", 409)
    items = news_service.check_gift_items(items)
    news_service.send_gift(db, admin, [target.character.id], message, coins, items)
    _audit(db, admin, "gift", target, _gift_note(message, coins, items))
    db.commit()
    hub.push({"type": "gift"}, {target.character.id})
    return _summary(target)


def gift_many(db: Session, admin: User, who: str, message: str, coins: int, items: list[dict[str, Any]]) -> int:
    from app.websocket.hub import hub

    items = news_service.check_gift_items(items)
    ids = news_service.gift_targets(db, who)
    if not ids:
        raise GameError("NO_TARGET", "Hiện không có ai để tặng.", 409)
    news_service.send_gift(db, admin, ids, message, coins, items)
    _audit(db, admin, "gift_online" if who == "online" else "gift_all", None,
           {**_gift_note(message, coins, items), "players": len(ids)})
    db.commit()
    hub.push({"type": "gift"}, set(ids))
    return len(ids)


def announce(db: Session, admin: User, **fields: Any) -> dict[str, Any]:
    from app.websocket.hub import hub

    row = news_service.post(db, admin, **fields)
    _audit(db, admin, "announce", None, {"reason": row.title})
    db.commit()
    out = news_service.announcement_out(row)
    hub.push({"type": "announce", "announcement": out})
    return out


def remove_announcement(db: Session, admin: User, announcement_id: int) -> None:
    from app.websocket.hub import hub

    row = db.get(Announcement, announcement_id)
    if row is None:
        raise GameError("ANNOUNCEMENT_NOT_FOUND", "Thông báo này đã được gỡ rồi.", 404)
    _audit(db, admin, "remove_announcement", None, {"reason": row.title})
    db.delete(row)
    db.commit()
    hub.push({"type": "unannounce", "id": announcement_id})


def delete_user(db: Session, admin: User, user_id: int, confirm_username: str) -> dict[str, Any]:
    target = _get_user(db, user_id)
    _not_self(admin, target, "Bạn không thể tự xóa tài khoản của mình.")
    if confirm_username.strip().lower() != target.username:
        raise GameError("CONFIRM_MISMATCH", "Tên xác nhận không khớp với tài khoản cần xóa.", 422)
    from app.services import house_service
    from app.websocket.hub import hub

    hub.kick_character_of_user(target.id)
    info = {"username": target.username, "had_character": target.character is not None}
    _audit(db, admin, "delete_user", target, info)
    db.delete(target)  # nhân vật và mọi dữ liệu con bị xóa theo (ON DELETE CASCADE)
    db.commit()
    house_service.refresh_house_blocks(db)  # nhà của người bị xóa không còn là vật cản
    leaderboard_service.clear_cache()
    return {"deleted": True, **info}
