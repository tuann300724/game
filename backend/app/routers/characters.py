"""Router nhân vật: tạo, xem, lưu vị trí."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routers.deps import get_current_user, rate_limit_user
from app.schemas.actions import PositionedAction
from app.schemas.character import (
    BuildingActionRequest,
    CharacterCreate,
    CharacterResponse,
    EatRequest,
    PositionResult,
    PositionUpdate,
    RestRequest,
    VitalsSettings,
)
from app.services import character_service, vitals_service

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


@router.put("/me/position", response_model=PositionResult)
def save_position(
    body: PositionUpdate,
    user: User = Depends(rate_limit_user("position_save")),
    db: Session = Depends(get_db),
) -> PositionResult:
    return character_service.save_position(db, user, body.x, body.y, body.teleport_ready_at)


@router.get("/me/vitals")
def get_vitals(user: User = Depends(rate_limit_user("vitals")), db: Session = Depends(get_db)) -> dict[str, Any]:
    """Chỉ số sức khỏe hiện tại, do server tính từ timestamp."""
    return {"ok": True, "vitals": vitals_service.snapshot(db, character_service.get_character(db, user))}


@router.put("/me/vitals/settings")
def set_vitals_settings(
    body: VitalsSettings,
    user: User = Depends(rate_limit_user("vitals")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Bật/tắt chế độ thư giãn (giảm mạnh mức phạt)."""
    return {"ok": True, "vitals": vitals_service.set_relaxed(db, character_service.get_character(db, user), body.relaxed)}


@router.post("/me/rest")
def rest(
    body: RestRequest,
    user: User = Depends(rate_limit_user("vitals")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    messages = {"sleep": "Ngủ ngon nhé! Thể lực và sức khỏe đang hồi nhanh.", "sit": "Ngồi nghỉ một lát, thể lực đang hồi dần.", "idle": ""}
    return {"ok": True, "message": messages[body.mode], "vitals": character_service.rest_character(db, user, body.mode)}


@router.post("/me/medicine")
def use_medicine(
    body: EatRequest,
    user: User = Depends(rate_limit_user("medicine")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    result = vitals_service.use_medicine(db, user, body.item_code)
    return {"ok": True, **result, "character": character_service.to_out(db, character_service.get_character(db, user))}


@router.post("/me/examine")
def examine(
    body: PositionedAction,
    user: User = Depends(rate_limit_user("medicine")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    result = vitals_service.examine(db, user, body.x, body.y)
    return {"ok": True, **result, "character": character_service.to_out(db, character_service.get_character(db, user))}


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
