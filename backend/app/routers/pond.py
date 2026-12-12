"""Router ao cá ở đảo nhà."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routers.deps import rate_limit_user
from app.schemas.actions import PositionedAction
from app.services import character_service, pond_service

router = APIRouter(prefix="/pond", tags=["Ao cá"])


class ReleaseAction(PositionedAction):
    item_code: str = Field(min_length=1, max_length=64)


class UpgradeAction(PositionedAction):
    level: int = Field(ge=2, le=100)


class RenameAction(BaseModel):
    name: str = Field(max_length=64)


def _with_character(db: Session, user: User, payload: dict[str, Any]) -> dict[str, Any]:
    return {"ok": True, **payload, "character": character_service.to_out(db, character_service.get_character(db, user))}


@router.get("")
def my_pond(user: User = Depends(rate_limit_user("pond")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, "pond": pond_service.my_pond(db, user)}


@router.post("/release")
def release(body: ReleaseAction, user: User = Depends(rate_limit_user("pond")),
            db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, pond_service.release(db, user, body.x, body.y, body.item_code))


@router.post("/feed")
def feed(body: PositionedAction, user: User = Depends(rate_limit_user("pond")),
         db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, pond_service.feed(db, user, body.x, body.y))


@router.post("/upgrade")
def upgrade(body: UpgradeAction, user: User = Depends(rate_limit_user("pond")),
            db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, pond_service.upgrade(db, user, body.x, body.y, body.level))


@router.post("/{pond_fish_id}/take")
def take(pond_fish_id: int, body: PositionedAction, user: User = Depends(rate_limit_user("pond")),
         db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, pond_service.take(db, user, body.x, body.y, pond_fish_id))


@router.put("/{pond_fish_id}/name")
def rename(pond_fish_id: int, body: RenameAction, user: User = Depends(rate_limit_user("pond")),
           db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **pond_service.rename(db, user, pond_fish_id, body.name)}
