"""Router khu câu cá mới và ra khơi (Giai đoạn 8A). Vé tới đầm và cảng vẫn mua ở /transport."""
from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends
from pydantic import Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routers.deps import rate_limit_user
from app.schemas.actions import PositionedAction
from app.services import character_service, clock, sea_service, zone_service

router = APIRouter(tags=["Khu câu cá & ra khơi"])
_limit = rate_limit_user("sea")


class StartTrip(PositionedAction):
    zone: str = Field(min_length=1, max_length=16)
    boat: str = Field(min_length=1, max_length=16)
    ice_box: str = Field(default="none", min_length=1, max_length=16)


class Anchor(PositionedAction):
    down: bool


class ClaimHold(PositionedAction):
    how: Literal["sell", "bag", "home"]


def _with_character(db: Session, user: User, result: dict[str, Any]) -> dict[str, Any]:
    return {"ok": True, **result, "character": character_service.to_out(db, character_service.get_character(db, user))}


@router.get("/zones")
def zones(user: User = Depends(_limit), db: Session = Depends(get_db)) -> dict[str, Any]:
    """Mọi khu câu cá: đã mở chưa, đang sương mù không, đàn cá ở từng điểm câu."""
    return {"ok": True, **zone_service.list_zones(db, user)}


@router.get("/sea/weather")
def weather() -> dict[str, Any]:
    """Bảng dự báo sóng gió ở cảng, giống nhau cho mọi người."""
    return {"ok": True, "forecast": sea_service.forecast(clock.utcnow())}


@router.get("/sea")
def board(user: User = Depends(_limit), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **sea_service.board(db, user)}


@router.post("/sea/zones/{zone_id}/unlock")
def unlock(zone_id: str, body: PositionedAction, user: User = Depends(_limit), db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, sea_service.unlock_zone(db, user, body.x, body.y, zone_id))


@router.post("/sea/boats/{boat_id}/buy")
def buy_boat(boat_id: str, body: PositionedAction, user: User = Depends(_limit), db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, sea_service.buy_boat(db, user, body.x, body.y, boat_id))


@router.post("/sea/trips")
def start(body: StartTrip, user: User = Depends(_limit), db: Session = Depends(get_db)) -> dict[str, Any]:
    """Thuê thuyền (hoặc dùng thuyền của mình) và ra khơi. Giá, thời tiết, thể lực, khối lượng do server kiểm tra."""
    return _with_character(db, user, sea_service.start_trip(db, user, body.x, body.y, body.zone, body.boat, body.ice_box))


@router.get("/sea/trip")
def status(user: User = Depends(_limit), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **sea_service.trip_status(db, user)}


@router.post("/sea/trip/anchor")
def anchor(body: Anchor, user: User = Depends(_limit), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **sea_service.set_anchor(db, user, body.x, body.y, body.down)}


@router.post("/sea/trip/return")
def end(user: User = Depends(_limit), db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, sea_service.end_trip(db, user))


@router.post("/sea/hold/claim")
def claim(body: ClaimHold, user: User = Depends(_limit), db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, sea_service.claim_hold(db, user, body.x, body.y, body.how))
