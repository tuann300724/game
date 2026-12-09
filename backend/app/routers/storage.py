"""Router kho đồ ở nhà và balo."""
from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routers.deps import rate_limit_user
from app.schemas.actions import PositionedAction
from app.services import character_service, storage_service

router = APIRouter(tags=["Kho đồ"])


class Transfer(BaseModel):
    direction: Literal["store", "take"]
    item_code: str = Field(min_length=1, max_length=64)
    quantity: int = Field(ge=1, le=9999, strict=True)


def _with_character(db: Session, user: User, payload: dict[str, Any]) -> dict[str, Any]:
    return {"ok": True, **payload, "character": character_service.to_out(db, character_service.get_character(db, user))}


@router.get("/storage")
def storage(user: User = Depends(rate_limit_user("storage")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, "storage": storage_service.view(db, character_service.get_character(db, user))}


@router.post("/storage/{container_id}/transfer")
def transfer(container_id: int, body: Transfer, user: User = Depends(rate_limit_user("storage")),
             db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, storage_service.transfer(
        db, user, container_id, body.item_code, body.quantity, body.direction == "store"))


@router.post("/storage/{container_id}/store-all")
def store_all(container_id: int, user: User = Depends(rate_limit_user("storage")),
              db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, storage_service.store_all(db, user, container_id))


@router.post("/inventory/bag/upgrade")
def upgrade_bag(body: PositionedAction, user: User = Depends(rate_limit_user("shop")),
                db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, storage_service.upgrade_bag(db, user, body.x, body.y))
