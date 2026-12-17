"""Router trang cá nhân người chơi."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routers.deps import rate_limit_user
from app.schemas.profile import AvatarUpload, ProfileUpdate
from app.services import avatar_service, profile_service

router = APIRouter(prefix="/profiles", tags=["Trang cá nhân"])
images = APIRouter(prefix="/avatars", tags=["Trang cá nhân"])


@router.get("/me")
def my_profile(user: User = Depends(rate_limit_user("profile_view")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, "profile": profile_service.my_profile(db, user)}


@router.put("/me")
def update_profile(body: ProfileUpdate, user: User = Depends(rate_limit_user("profile_edit")),
                   db: Session = Depends(get_db)) -> dict[str, Any]:
    profile = profile_service.update_profile(db, user, **body.model_dump())
    return {"ok": True, "message": "Đã lưu trang cá nhân!", "profile": profile}


@router.put("/me/avatar")
def upload_avatar(body: AvatarUpload, user: User = Depends(rate_limit_user("avatar")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **avatar_service.upload(db, user, body.image)}


@router.delete("/me/avatar")
def remove_avatar(user: User = Depends(rate_limit_user("avatar")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **avatar_service.remove_mine(db, user)}


@images.get("/{token}")
def avatar_image(token: str, db: Session = Depends(get_db)) -> Response:
    """Thẻ <img> không gửi được token đăng nhập nên ảnh mở công khai, nhưng địa chỉ là chuỗi ngẫu nhiên."""
    return Response(avatar_service.image_of(db, token), media_type="image/jpeg", headers={
        "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox"})


@router.get("/{character_id}")
def public_profile(character_id: int, user: User = Depends(rate_limit_user("profile_view")),
                   db: Session = Depends(get_db)) -> dict[str, Any]:
    """Chỉ thông tin công khai; phần chủ trang đã ẩn trả về null."""
    return {"ok": True, "profile": profile_service.public_profile(db, user, character_id)}
