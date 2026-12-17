"""API quản trị (/api/v1/admin/*): chỉ tài khoản is_admin mới dùng được."""
from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routers.deps import get_current_user
from app.schemas.admin import (
    AdminFlagRequest,
    AnnouncementRequest,
    BanRequest,
    CoinAdjustRequest,
    DeleteUserRequest,
    ExpAdjustRequest,
    GiftManyRequest,
    GiftRequest,
    PasswordResetRequest,
    SetLevelRequest,
)
from app.services import admin_service, news_service
from app.services.errors import GameError
from app.services.rate_limit import rate_limiter

router = APIRouter(prefix="/admin", tags=["Quản trị"])


def require_admin(user: User = Depends(get_current_user)) -> User:
    """Chặn mọi tài khoản không phải admin; có rate limit riêng cho thao tác quản trị."""
    if not user.is_admin:
        raise GameError("FORBIDDEN", "Bạn không có quyền quản trị.", 403)
    rate_limiter.hit("admin", f"u{user.id}")
    return user


@router.get("/stats")
def stats(_admin: User = Depends(require_admin), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, "stats": admin_service.stats(db)}


@router.get("/users")
def list_users(
    q: str = Query(default="", max_length=40),
    status: Literal["all", "active", "banned", "admin"] = "all",
    page: int = Query(default=1, ge=1, le=100_000),
    size: int = Query(default=20, ge=1, le=100),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return {"ok": True, **admin_service.list_users(db, q, status, page, size)}


@router.get("/users/{user_id}")
def user_detail(user_id: int, _admin: User = Depends(require_admin), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, "user": admin_service.user_detail(db, user_id)}


@router.post("/users/{user_id}/ban")
def ban(user_id: int, body: BanRequest, admin: User = Depends(require_admin),
        db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, "user": admin_service.set_banned(db, admin, user_id, body.banned, body.reason)}


@router.post("/users/{user_id}/avatar/remove")
def remove_avatar(user_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, "user": admin_service.remove_avatar(db, admin, user_id)}


@router.post("/users/{user_id}/logout")
def force_logout(user_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, "user": admin_service.force_logout(db, admin, user_id)}


@router.post("/users/{user_id}/admin")
def set_admin(user_id: int, body: AdminFlagRequest, admin: User = Depends(require_admin),
              db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, "user": admin_service.set_admin(db, admin, user_id, body.is_admin)}


@router.post("/users/{user_id}/password")
def reset_password(user_id: int, body: PasswordResetRequest, admin: User = Depends(require_admin),
                   db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, "user": admin_service.reset_password(db, admin, user_id, body.new_password)}


@router.post("/users/{user_id}/coins")
def adjust_coins(user_id: int, body: CoinAdjustRequest, admin: User = Depends(require_admin),
                 db: Session = Depends(get_db)) -> dict[str, Any]:
    if body.delta == 0:
        raise GameError("VALIDATION_ERROR", "Số xu thay đổi phải khác 0.", 422)
    return {"ok": True, "user": admin_service.adjust_coins(db, admin, user_id, body.delta, body.reason)}


@router.post("/users/{user_id}/exp")
def adjust_exp(user_id: int, body: ExpAdjustRequest, admin: User = Depends(require_admin),
               db: Session = Depends(get_db)) -> dict[str, Any]:
    if body.delta == 0:
        raise GameError("VALIDATION_ERROR", "Số kinh nghiệm thay đổi phải khác 0.", 422)
    return {"ok": True, "user": admin_service.adjust_exp(db, admin, user_id, body.delta, body.reason, body.track)}


@router.post("/users/{user_id}/level")
def set_level(user_id: int, body: SetLevelRequest, admin: User = Depends(require_admin),
              db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, "user": admin_service.set_level(db, admin, user_id, body.level, body.reason, body.track)}


@router.post("/users/{user_id}/gift")
def gift_user(user_id: int, body: GiftRequest, admin: User = Depends(require_admin),
              db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, "user": admin_service.gift_user(db, admin, user_id, body.message, body.coins,
                                                        [i.model_dump() for i in body.items])}


@router.post("/gifts")
def gift_many(body: GiftManyRequest, admin: User = Depends(require_admin), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, "sent": admin_service.gift_many(db, admin, body.target, body.message, body.coins,
                                                        [i.model_dump() for i in body.items])}


@router.get("/gifts/catalog")
def gift_catalog(_admin: User = Depends(require_admin)) -> dict[str, Any]:
    return {"ok": True, "items": list(news_service.gift_catalog().values())}


@router.get("/announcements")
def announcements(_admin: User = Depends(require_admin), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, "announcements": news_service.active_announcements(db)}


@router.post("/announcements")
def announce(body: AnnouncementRequest, admin: User = Depends(require_admin), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, "announcement": admin_service.announce(db, admin, **body.model_dump())}


@router.post("/announcements/{announcement_id}/delete")
def remove_announcement(announcement_id: int, admin: User = Depends(require_admin),
                        db: Session = Depends(get_db)) -> dict[str, Any]:
    admin_service.remove_announcement(db, admin, announcement_id)
    return {"ok": True}


@router.post("/users/{user_id}/delete")
def delete_user(user_id: int, body: DeleteUserRequest, admin: User = Depends(require_admin),
                db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **admin_service.delete_user(db, admin, user_id, body.confirm_username)}


@router.get("/audit")
def audit(
    page: int = Query(default=1, ge=1, le=100_000),
    size: int = Query(default=30, ge=1, le=100),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return {"ok": True, **admin_service.audit_log(db, page, size)}
