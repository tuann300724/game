"""Router nhân vật: tạo, xem, lưu vị trí."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routers.deps import get_current_user, rate_limit_user
from app.schemas.character import (
    AppearanceUpdate,
    BuildingActionRequest,
    CharacterCreate,
    CharacterResponse,
    EatRequest,
    PositionResult,
    PositionUpdate,
    RestRequest,
)
from app.services import character_service

router = APIRouter(prefix="/characters", tags=["Nhân vật"])


@router.post("", response_model=CharacterResponse, status_code=status.HTTP_201_CREATED)
def create_character(
    body: CharacterCreate,
    user: User = Depends(rate_limit_user("character_create")),
    db: Session = Depends(get_db),
) -> CharacterResponse:
    character = character_service.create_character(
        db, user, body.name, body.hair_color, body.shirt_color, body.gender, body.body_type,
        body.hair_style, body.outfit, body.look,
    )
    return CharacterResponse(character=character_service.to_out(db, character))


@router.get("/me", response_model=CharacterResponse)
def get_my_character(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> CharacterResponse:
    character = character_service.get_character(db, user)
    from app.services.house_service import _owned_house, ensure_house

    if _owned_house(db, character.id) is None:  # người chơi từ trước khi có đảo riêng: tặng nhà ngay khi vào game
        ensure_house(db, character)
        db.commit()
    return CharacterResponse(character=character_service.to_out(db, character))


@router.put("/me/appearance", response_model=CharacterResponse)
def update_appearance(
    body: AppearanceUpdate,
    user: User = Depends(rate_limit_user("social")),
    db: Session = Depends(get_db),
) -> CharacterResponse:
    character = character_service.update_appearance(
        db, user, body.hair_color, body.shirt_color, body.hair_style, body.outfit, body.look
    )
    from app.websocket.hub import hub

    hub.update_look(character)  # người chơi xung quanh thấy bộ đồ mới ở snapshot kế tiếp
    return CharacterResponse(character=character_service.to_out(db, character))


@router.put("/me/position", response_model=PositionResult)
def save_position(
    body: PositionUpdate,
    user: User = Depends(rate_limit_user("position_save")),
    db: Session = Depends(get_db),
) -> PositionResult:
    return character_service.save_position(db, user, body.x, body.y)


@router.post("/me/rest")
def rest(
    body: RestRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    character, gained = character_service.rest_character(db, user, body.mode)
    msg = "Ngủ một giấc thật ngon, thể lực đã hồi đầy!" if body.mode == "sleep" else f"Nghỉ ngơi thư giãn (+{gained} thể lực)."
    return {"ok": True, "gained": gained, "message": msg, "character": character_service.to_out(db, character)}


@router.post("/me/eat")
def eat(
    body: EatRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    character, name, gained, remaining = character_service.eat_item(db, user, body.item_code)
    return {
        "ok": True,
        "gained": gained,
        "message": f"Đã ăn {name} (+{gained} thể lực)!",
        "inventory": [{"item_code": body.item_code, "quantity": remaining}],
        "character": character_service.to_out(db, character),
    }


@router.post("/me/visit-building")
def visit_building(
    body: BuildingActionRequest,
    user: User = Depends(rate_limit_user("shop")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    character, message = character_service.visit_building(db, user, body.building_name, body.action_id, body.x, body.y)
    return {"ok": True, "message": message, "character": character_service.to_out(db, character)}
