"""Router đảo riêng & Sảnh chính: đi thuyền, ngắm đảo người khác."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routers.deps import rate_limit_user
from app.schemas.actions import TravelAction
from app.services import character_service, islands_service

router = APIRouter(tags=["Đảo riêng"])


@router.post("/travel")
def travel(body: TravelAction, user: User = Depends(rate_limit_user("travel")),
           db: Session = Depends(get_db)) -> dict[str, Any]:
    result = islands_service.travel(db, user, body.x, body.y, body.to)
    character = character_service.get_character(db, user)
    return {"ok": True, **result, "character": character_service.to_out(db, character).model_dump()}


@router.get("/islands/{character_id}")
def view_island(character_id: int, user: User = Depends(rate_limit_user("island_view")),
                db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **islands_service.view_island(db, user, character_id)}
