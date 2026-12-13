"""Router trang cá nhân người chơi."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routers.deps import rate_limit_user
from app.schemas.profile import ProfileUpdate
from app.services import profile_service

router = APIRouter(prefix="/profiles", tags=["Trang cá nhân"])


@router.get("/me")
def my_profile(user: User = Depends(rate_limit_user("profile_view")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, "profile": profile_service.my_profile(db, user)}


@router.put("/me")
def update_profile(body: ProfileUpdate, user: User = Depends(rate_limit_user("profile_edit")),
                   db: Session = Depends(get_db)) -> dict[str, Any]:
    profile = profile_service.update_profile(db, user, **body.model_dump())
    return {"ok": True, "message": "Đã lưu trang cá nhân!", "profile": profile}


@router.get("/{character_id}")
def public_profile(character_id: int, user: User = Depends(rate_limit_user("profile_view")),
                   db: Session = Depends(get_db)) -> dict[str, Any]:
    """Chỉ thông tin công khai; phần chủ trang đã ẩn trả về null."""
    return {"ok": True, "profile": profile_service.public_profile(db, user, character_id)}
