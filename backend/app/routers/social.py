"""Router giai đoạn 5: nhiệm vụ hằng ngày, thành tựu, bảng xếp hạng, người chơi online."""
from __future__ import annotations

import time
from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routers.deps import get_current_user, rate_limit_user
from app.schemas.actions import PositionedAction
from app.services import character_service, leaderboard_service, progress_service
from app.services.game_data import get_game_data
from app.websocket.hub import hub

router = APIRouter(tags=["Xã hội & nhiệm vụ"])

_online_cache: tuple[float, list[dict[str, Any]]] = (0.0, [])


def _with_character(db: Session, user: User, payload: dict[str, Any]) -> dict[str, Any]:
    character = character_service.get_character(db, user)
    return {"ok": True, **payload, "character": character_service.to_out(db, character).model_dump()}


@router.get("/quests")
def quests(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **progress_service.list_quests(db, user)}


@router.post("/quests/{quest_id}/accept")
def accept_quest(quest_id: int, body: PositionedAction, user: User = Depends(rate_limit_user("quest")),
                 db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **progress_service.accept_quest(db, user, quest_id, body.x, body.y)}


@router.post("/quests/{quest_id}/claim")
def claim_quest(quest_id: int, body: PositionedAction, user: User = Depends(rate_limit_user("quest")),
                db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, progress_service.claim_quest(db, user, quest_id, body.x, body.y))


@router.get("/achievements")
def achievements(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **progress_service.list_achievements(db, user)}


@router.get("/leaderboards/{kind}")
def leaderboards(kind: str, user: User = Depends(rate_limit_user("leaderboard")),
                 db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **leaderboard_service.leaderboard(db, user, kind)}


@router.get("/online")
def online(user: User = Depends(get_current_user)) -> dict[str, Any]:
    """Danh sách người đang online (cache ngắn để nhiều người mở cùng lúc không tốn công)."""
    global _online_cache
    ttl = get_game_data().realtime.online_cache_seconds
    now = time.monotonic()
    if now - _online_cache[0] > ttl:
        _online_cache = (now, hub.online())
    players = _online_cache[1]
    return {"ok": True, "count": len(players), "players": players}
