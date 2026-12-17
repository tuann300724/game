"""Router khung cửa hàng: xem kệ, thử đồ, giỏ mua sắm, thanh toán."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from pydantic import Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routers.deps import rate_limit_user
from app.schemas.actions import PositionedAction
from app.services import basket_service, character_service, clock, shop_service

router = APIRouter(prefix="/shops", tags=["Cửa hàng"])


class BasketItem(PositionedAction):
    item_code: str = Field(min_length=1, max_length=64)
    # Số lượng muốn có trong giỏ; 0 = bỏ ra. Không nhận giá từ client
    quantity: int = Field(ge=0, le=99)


class Checkout(PositionedAction):
    deliver: bool = False  # gửi về kho ở nhà (có phí)


class TryOn(PositionedAction):
    item_codes: list[str] = Field(max_length=6)


class ChangeHair(PositionedAction):
    hair_style: str | None = Field(default=None, max_length=16)
    hair_color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")


@router.get("")
def list_shops(_: User = Depends(rate_limit_user("basket"))) -> dict[str, Any]:
    return {"ok": True, "shops": basket_service.list_shops(clock.utcnow())}


@router.delete("/basket")
def cancel_basket(user: User = Depends(rate_limit_user("basket")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **basket_service.cancel(db, user)}


@router.get("/{shop_id}/shelf")
def view_shelf(shop_id: str, user: User = Depends(rate_limit_user("basket")), db: Session = Depends(get_db)) -> dict[str, Any]:
    """Tiệm đồ câu và nhà hàng: hàng bày hôm nay và giá thu mua cá đang có."""
    return {"ok": True, **shop_service.shelf(db, user, shop_id)}


@router.get("/{shop_id}")
def view_shop(shop_id: str, user: User = Depends(rate_limit_user("basket")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **basket_service.view(db, user, shop_id)}


@router.put("/{shop_id}/basket")
def set_basket_item(shop_id: str, body: BasketItem, user: User = Depends(rate_limit_user("basket")),
                    db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **basket_service.set_item(db, user, shop_id, body.x, body.y, body.item_code, body.quantity)}


@router.post("/{shop_id}/checkout")
def checkout(shop_id: str, body: Checkout, user: User = Depends(rate_limit_user("shop")),
             db: Session = Depends(get_db)) -> dict[str, Any]:
    result = basket_service.checkout(db, user, shop_id, body.x, body.y, body.deliver)
    return {"ok": True, **result, "character": character_service.to_out(db, character_service.get_character(db, user))}


@router.post("/{shop_id}/try-on")
def try_on(shop_id: str, body: TryOn, user: User = Depends(rate_limit_user("basket")),
           db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **basket_service.try_on(db, user, shop_id, body.x, body.y, body.item_codes)}


@router.post("/{shop_id}/hair")
def change_hair(shop_id: str, body: ChangeHair, user: User = Depends(rate_limit_user("basket")),
                db: Session = Depends(get_db)) -> dict[str, Any]:
    from app.websocket.hub import hub

    character = basket_service.change_hair(db, user, shop_id, body.x, body.y, body.hair_style, body.hair_color)
    hub.update_look(character)
    return {"ok": True, "character": character_service.to_out(db, character)}
