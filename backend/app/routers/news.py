"""Router bảng thông báo và hộp quà của người chơi."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routers.deps import rate_limit_user
from app.services import news_service

router = APIRouter(prefix="/news", tags=["Thông báo và quà"])


@router.get("")
def my_news(user: User = Depends(rate_limit_user("news")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **news_service.my_news(db, user)}


@router.post("/gifts/{gift_id}/claim")
def claim(gift_id: int, user: User = Depends(rate_limit_user("news")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **news_service.claim(db, user, gift_id)}
