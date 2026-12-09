"""Router giai đoạn 4: nhà ở, nội thất, tham quan, lưu bút, thích, bạn bè."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routers.deps import get_current_user, rate_limit_user
from app.schemas.house import (
    BuyFurniture,
    BuyHouse,
    ChangeFloor,
    FriendRequest,
    GuestbookPost,
    LayoutName,
    SaveExterior,
    SaveInterior,
    SetAccess,
    UpgradeHouse,
    UseFixture,
)
from app.services import character_service, fixture_service, house_service

router = APIRouter(tags=["Nhà ở"])


def _with_character(db: Session, user: User, payload: dict[str, Any]) -> dict[str, Any]:
    character = character_service.get_character(db, user)
    return {"ok": True, **payload, "character": character_service.to_out(db, character).model_dump()}


# ---------- Lô đất & mua nhà ----------
@router.get("/houses/lots")
def house_lots(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **house_service.lots(db, user)}


@router.post("/houses/buy")
def buy_house(body: BuyHouse, user: User = Depends(rate_limit_user("housing")),
              db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, house_service.buy_house(db, user, body.x, body.y, body.lot_index, body.template_id))


@router.get("/houses/templates")
def house_templates(_user: User = Depends(get_current_user)) -> dict[str, Any]:
    return {"ok": True, **house_service.templates_view()}


@router.get("/houses/me/upgrade-preview")
def upgrade_preview(template_id: str, user: User = Depends(rate_limit_user("housing")),
                    db: Session = Depends(get_db)) -> dict[str, Any]:
    """Xem trước nâng cấp: món nào về phòng nào, món nào vào kho. Không thay đổi gì."""
    return {"ok": True, **house_service.upgrade_preview(db, user, template_id)}


@router.post("/houses/me/upgrade")
def upgrade_house(body: UpgradeHouse, user: User = Depends(rate_limit_user("housing")),
                  db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, house_service.upgrade_house(db, user, body.x, body.y, body.template_id))


# ---------- Nhà của tôi ----------
@router.get("/houses/me")
def my_house(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **house_service.my_house(db, user)}


@router.post("/houses/me/floor")
def change_floor(body: ChangeFloor, user: User = Depends(rate_limit_user("housing")),
                 db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **fixture_service.change_floor(db, user, body.floor)}


@router.post("/houses/me/fixtures/{fixture_id}/use")
def use_fixture(fixture_id: str, body: UseFixture, user: User = Depends(rate_limit_user("housing")),
                db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **fixture_service.use_fixture(db, user, fixture_id, body.item_code)}


@router.put("/houses/me/interior")
def save_interior(body: SaveInterior, user: User = Depends(rate_limit_user("housing")),
                  db: Session = Depends(get_db)) -> dict[str, Any]:
    """Lưu mọi thay đổi nội thất trong MỘT transaction — lỗi ở bất kỳ thao tác nào thì không có gì thay đổi."""
    settings = body.model_dump(include={"floor_style", "wallpaper", "lighting", "lights_on", "fixtures"})
    ops = [op.model_dump() for op in body.ops]
    return _with_character(db, user, house_service.save_interior(db, user, ops, settings))


@router.put("/houses/me/exterior")
def save_exterior(body: SaveExterior, user: User = Depends(rate_limit_user("housing")),
                  db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **house_service.save_exterior(db, user, body.x, body.y, body.model_dump())}


@router.put("/houses/me/access")
def set_access(body: SetAccess, user: User = Depends(rate_limit_user("housing")),
               db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **house_service.set_access(db, user, body.access)}


@router.put("/houses/me/layouts/{slot}")
def save_layout(slot: int, body: LayoutName, user: User = Depends(rate_limit_user("housing")),
                db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **house_service.save_layout(db, user, slot, body.name)}


@router.post("/houses/me/layouts/{slot}/load")
def load_layout(slot: int, user: User = Depends(rate_limit_user("housing")),
                db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **house_service.load_layout(db, user, slot)}


# ---------- Nội thất ----------
@router.post("/furniture/buy")
def buy_furniture(body: BuyFurniture, user: User = Depends(rate_limit_user("shop")),
                  db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, house_service.buy_furniture(db, user, body.x, body.y, body.furniture_id, body.quantity))


# ---------- Tham quan ----------
@router.get("/houses/{house_id}")
def view_house(house_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **house_service.view_house(db, user, house_id)}


@router.get("/houses/{house_id}/guestbook")
def guestbook(house_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **house_service.guestbook(db, user, house_id)}


@router.post("/houses/{house_id}/guestbook")
def post_guestbook(house_id: int, body: GuestbookPost, user: User = Depends(rate_limit_user("guestbook")),
                   db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **house_service.post_guestbook(db, user, house_id, body.message)}


@router.delete("/guestbook/{entry_id}")
def delete_guestbook(entry_id: int, user: User = Depends(rate_limit_user("social")),
                     db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **house_service.delete_guestbook(db, user, entry_id)}


@router.put("/houses/{house_id}/like")
def like(house_id: int, user: User = Depends(rate_limit_user("social")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **house_service.set_like(db, user, house_id, True)}


@router.delete("/houses/{house_id}/like")
def unlike(house_id: int, user: User = Depends(rate_limit_user("social")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **house_service.set_like(db, user, house_id, False)}


# ---------- Bạn bè ----------
@router.get("/friends")
def friends(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **house_service.friends(db, user)}


@router.post("/friends/requests")
def friend_request(body: FriendRequest, user: User = Depends(rate_limit_user("social")),
                   db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **house_service.request_friend(db, user, body.name)}


@router.post("/friends/requests/{request_id}/accept")
def friend_accept(request_id: int, user: User = Depends(rate_limit_user("social")),
                  db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **house_service.accept_friend(db, user, request_id)}


@router.delete("/friends/{character_id}")
def friend_remove(character_id: int, user: User = Depends(rate_limit_user("social")),
                  db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **house_service.remove_friend(db, user, character_id)}
