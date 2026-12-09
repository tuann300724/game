"""Router trạm xe: xem chuyến, mua vé, lên xe."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from pydantic import Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routers.deps import rate_limit_user
from app.schemas.actions import PositionedAction
from app.services import character_service, transport_service

router = APIRouter(prefix="/transport", tags=["Trạm xe"])


class BuyTicket(PositionedAction):
    line: str = Field(min_length=1, max_length=16)  # giá vé do server tính


class Ride(PositionedAction):
    ticket_id: int = Field(ge=1)


def _with_character(db: Session, user: User, result: dict[str, Any]) -> dict[str, Any]:
    return {"ok": True, **result, "character": character_service.to_out(db, character_service.get_character(db, user))}


@router.get("")
def board(user: User = Depends(rate_limit_user("basket")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **transport_service.board(db, user)}


@router.post("/tickets")
def buy_ticket(body: BuyTicket, user: User = Depends(rate_limit_user("shop")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, transport_service.buy_ticket(db, user, body.x, body.y, body.line))


@router.post("/ride")
def ride(body: Ride, user: User = Depends(rate_limit_user("travel")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, transport_service.ride(db, user, body.x, body.y, body.ticket_id))
