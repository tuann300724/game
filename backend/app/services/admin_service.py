"""Nghiệp vụ quản trị người dùng. Mọi thao tác thay đổi dữ liệu đều ghi vào bảng admin_audit."""
from __future__ import annotations

import logging
from datetime import timedelta
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models import AdminAudit, Character, CurrencyTransaction, User
from app.services import inventory_service, leaderboard_service
from app.services.clock import utcnow
from app.services.errors import GameError
from app.services.game_data import get_game_data
from app.services.progression import add_character_exp
from app.services.security import hash_password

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
    else:
        out["transactions"] = []
    out["audit"] = [_audit_out(a) for a in db.scalars(
        select(AdminAudit).where(AdminAudit.target_user_id == user.id).order_by(AdminAudit.id.desc()).limit(15)
    ).all()]
    return out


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
    _audit(db, admin, "reset_password", target, {})  # không bao giờ ghi mật khẩu vào nhật ký
    db.commit()
    return _summary(target)


def adjust_coins(db: Session, admin: User, user_id: int, delta: int, reason: str) -> dict[str, Any]:
    target = _get_user(db, user_id)
    character = target.character
    if character is None:
        raise GameError("NO_CHARACTER", "Tài khoản này chưa tạo nhân vật.", 409)
    # Khóa dòng nhân vật để không đè lên giao dịch đang diễn ra của người chơi
    db.refresh(character, with_for_update=True)
    balance = inventory_service.change_coins(db, character, delta, "admin_adjust", ref=f"admin:{admin.username}")
    _audit(db, admin, "adjust_coins", target, {"delta": delta, "balance_after": balance, "reason": reason})
    db.commit()
    leaderboard_service.clear_cache()
    return _summary(target)


def adjust_exp(db: Session, admin: User, user_id: int, delta: int, reason: str) -> dict[str, Any]:
    """Cộng kinh nghiệm (tự lên cấp theo đường cong data/leveling.json) hoặc trừ trong cấp hiện tại (không tụt cấp)."""
    target = _get_user(db, user_id)
    character = target.character
    if character is None:
        raise GameError("NO_CHARACTER", "Tài khoản này chưa tạo nhân vật.", 409)
    db.refresh(character, with_for_update=True)
    before = (character.level, character.exp)
    if delta > 0:
        add_character_exp(character, delta)
    else:
        character.exp = max(0, character.exp + delta)
    _audit(db, admin, "adjust_exp", target, {
        "delta": delta, "reason": reason, "level_before": before[0], "level_after": character.level,
        "exp_after": character.exp,
    })
    db.commit()
    leaderboard_service.clear_cache()
    return _summary(target)


def set_level(db: Session, admin: User, user_id: int, level: int, reason: str) -> dict[str, Any]:
    """Đặt thẳng cấp nhân vật (kinh nghiệm trong cấp về 0)."""
    max_level = get_game_data().leveling.max_level
    if not 1 <= level <= max_level:
        raise GameError("VALIDATION_ERROR", f"Cấp phải từ 1 đến {max_level}.", 422)
    target = _get_user(db, user_id)
    character = target.character
    if character is None:
        raise GameError("NO_CHARACTER", "Tài khoản này chưa tạo nhân vật.", 409)
    db.refresh(character, with_for_update=True)
    before = character.level
    character.level, character.exp = level, 0
    _audit(db, admin, "set_level", target, {"reason": reason, "level_before": before, "level_after": level})
    db.commit()
    leaderboard_service.clear_cache()
    return _summary(target)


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
