"""Router việc làm ở Thành phố Mây Xanh."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routers.deps import rate_limit_user
from app.schemas.actions import PositionedAction
from app.services import character_service, jobs_service

router = APIRouter(prefix="/jobs", tags=["Việc làm"])


class Drink(BaseModel):
    tea: str = Field(max_length=16)
    topping: str = Field(max_length=16)
    ice: str = Field(max_length=16)


class FinishAction(PositionedAction):
    drinks: list[Drink] = Field(default_factory=list, max_length=10)  # chỉ việc pha trà: từng ly theo thứ tự khách


def _with_character(db: Session, user: User, payload: dict[str, Any]) -> dict[str, Any]:
    return {"ok": True, **payload, "character": character_service.to_out(db, character_service.get_character(db, user))}


@router.get("")
def board(user: User = Depends(rate_limit_user("jobs")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **jobs_service.board(db, user)}


@router.post("/{job}/start")
def start(job: str, body: PositionedAction, user: User = Depends(rate_limit_user("jobs")),
          db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **jobs_service.start(db, user, job, body.x, body.y)}


@router.post("/shifts/{shift_id}/cancel")
def cancel(shift_id: int, user: User = Depends(rate_limit_user("jobs")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **jobs_service.cancel(db, user, shift_id)}


@router.post("/shifts/{shift_id}/finish")
def finish(shift_id: int, body: FinishAction, user: User = Depends(rate_limit_user("jobs")),
           db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, jobs_service.finish(db, user, shift_id, body.x, body.y, [d.model_dump() for d in body.drinks]))
