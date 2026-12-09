"""Router tủ đồ: xem đồ đã có, mặc đồ, lưu bộ trang phục."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Character, User
from app.routers.deps import rate_limit_user
from app.services import character_service, wardrobe_service

router = APIRouter(prefix="/wardrobe", tags=["Tủ đồ"])


class WearRequest(BaseModel):
    item_codes: list[str] = Field(min_length=1, max_length=7)


class PresetName(BaseModel):
    name: str = Field(default="", max_length=64)


def _result(db: Session, character: Character) -> dict[str, Any]:
    from app.websocket.hub import hub

    hub.update_look(character)  # người xung quanh thấy bộ đồ mới ở snapshot kế tiếp
    return {"ok": True, "wardrobe": wardrobe_service.payload(db, character), "character": character_service.to_out(db, character)}


@router.get("")
def wardrobe(user: User = Depends(rate_limit_user("wardrobe")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, "wardrobe": wardrobe_service.payload(db, character_service.get_character(db, user))}


@router.post("/wear")
def wear(body: WearRequest, user: User = Depends(rate_limit_user("wardrobe")), db: Session = Depends(get_db)) -> dict[str, Any]:
    character = character_service.get_character(db, user)
    wardrobe_service.wear(db, character, body.item_codes)
    return _result(db, character)


@router.put("/presets/{slot}")
def save_preset(slot: int, body: PresetName, user: User = Depends(rate_limit_user("wardrobe")),
                db: Session = Depends(get_db)) -> dict[str, Any]:
    character = character_service.get_character(db, user)
    wardrobe_service.save_preset(db, character, slot, body.name)
    return {"ok": True, "wardrobe": wardrobe_service.payload(db, character)}


@router.post("/presets/{slot}/wear")
def wear_preset(slot: int, user: User = Depends(rate_limit_user("wardrobe")), db: Session = Depends(get_db)) -> dict[str, Any]:
    character = character_service.get_character(db, user)
    wardrobe_service.wear_preset(db, character, slot)
    return _result(db, character)


@router.delete("/presets/{slot}")
def delete_preset(slot: int, user: User = Depends(rate_limit_user("wardrobe")), db: Session = Depends(get_db)) -> dict[str, Any]:
    character = character_service.get_character(db, user)
    wardrobe_service.delete_preset(db, character, slot)
    return {"ok": True, "wardrobe": wardrobe_service.payload(db, character)}
