"""Router giai đoạn 3: môi trường, túi đồ, câu cá, làm nông, cửa hàng."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routers.deps import get_current_user, rate_limit_user
from app.schemas.actions import (
    BuyOrder,
    CastRequest,
    EquipRequest,
    GardenBuy,
    GardenSell,
    GearAction,
    PlantAction,
    PositionedAction,
    ReelRequest,
    RodAction,
    SellOrder,
    ShopOrder,
    TackleAction,
    TileAction,
)
from app.services import character_service, clock, contest_service, farming_service, fishing_service, garden_service, gear_service, shop_service, vitals_service, zone_service
from app.services.environment import environment_payload
from app.services.game_data import get_game_data
from app.services.inventory_service import list_items

router = APIRouter(tags=["Lối sống"])


def _with_character(db: Session, user: User, payload: dict[str, Any]) -> dict[str, Any]:
    """Gắn thông tin nhân vật mới nhất (xu, exp, cấp, kỹ năng) vào kết quả để client cập nhật HUD."""
    character = character_service.get_character(db, user)
    return {"ok": True, **payload, "character": character_service.to_out(db, character).model_dump()}


# ---------- Môi trường ----------
@router.get("/world/environment")
def environment(map: str | None = None) -> dict[str, Any]:
    """Giờ trong game, ngày/đêm, thời tiết hiện tại và dự báo — giống nhau cho mọi người chơi. map: lấy nhiệt độ ở đó."""
    now = clock.utcnow()
    return {"ok": True, **environment_payload(now, get_game_data().environment),
            "temperature": vitals_service.outdoor_temperature(now, map), "fog": zone_service.fog_at(map, now)}


# ---------- Túi đồ ----------
@router.get("/inventory")
def inventory(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    character = character_service.get_character(db, user)
    return _with_character(db, user, {"items": list_items(db, character.id)})


# ---------- Câu cá ----------
@router.post("/fishing/cast")
def fishing_cast(body: CastRequest, user: User = Depends(rate_limit_user("fishing")),
                 db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, fishing_service.cast(
        db, user, body.x, body.y, body.facing, body.power, body.bait, body.request_id))


@router.post("/fishing/reel")
def fishing_reel(body: ReelRequest, user: User = Depends(rate_limit_user("fishing")),
                 db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, fishing_service.reel(db, user, body.session_id, body.toggles))


@router.get("/fishing/collection")
def fishing_collection(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **fishing_service.collection(db, user)}


@router.post("/fishing/rods/buy")
def rod_buy(body: RodAction, user: User = Depends(rate_limit_user("shop")),
            db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, gear_service.buy_rod(db, user, body.x, body.y, body.level))


@router.post("/fishing/rods/craft")
def rod_craft(body: RodAction, user: User = Depends(rate_limit_user("shop")),
              db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, gear_service.craft_rod(db, user, body.x, body.y, body.level))


@router.post("/fishing/tackle/buy")
def tackle_buy(body: TackleAction, user: User = Depends(rate_limit_user("shop")),
               db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, gear_service.buy_tackle(db, user, body.x, body.y, body.tackle))


@router.get("/fishing/contest")
def contest(user: User = Depends(rate_limit_user("contest")), db: Session = Depends(get_db)) -> dict[str, Any]:
    """Giải câu cá tuần này: chủ đề, bảng cá nặng nhất, hạng của mình, kết quả tuần trước."""
    return {"ok": True, **contest_service.view(db, user)}


@router.post("/fishing/contest/join")
def contest_join(user: User = Depends(rate_limit_user("contest")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, contest_service.join(db, user))


@router.post("/fishing/rods/repair")
def rod_repair(body: RodAction, user: User = Depends(rate_limit_user("shop")),
               db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, gear_service.repair_rod(db, user, body.x, body.y, body.level))


@router.post("/fishing/bait/free")
def free_bait(body: PositionedAction, user: User = Depends(rate_limit_user("shop")),
              db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, gear_service.free_bait(db, user, body.x, body.y))


@router.post("/fishing/equip")
def equip_gear(body: EquipRequest, user: User = Depends(rate_limit_user("shop")),
               db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, gear_service.equip(db, user, body.rod_level, body.bait))


# ---------- Làm nông ----------
@router.get("/farm")
def farm(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, **farming_service.get_farm(db, user)}


@router.get("/garden")
def garden(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    """Quầy vườn: đợt hàng hiện tại, giờ nhập đợt sau, số luống đã mở."""
    return {"ok": True, **garden_service.view(db, user)}


@router.post("/garden/buy")
def garden_buy(body: GardenBuy, user: User = Depends(rate_limit_user("shop")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, garden_service.buy(db, user, body.x, body.y, body.item_code, body.quantity))


@router.post("/garden/sell")
def garden_sell(body: GardenSell, user: User = Depends(rate_limit_user("shop")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, garden_service.sell(db, user, body.x, body.y, body.items))


@router.post("/garden/expand")
def garden_expand(body: PositionedAction, user: User = Depends(rate_limit_user("shop")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, garden_service.expand(db, user, body.x, body.y))


@router.post("/garden/use")
def garden_use(body: GearAction, user: User = Depends(rate_limit_user("farm_action")), db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, garden_service.use_gear(db, user, body.x, body.y, body.tile_x, body.tile_y, body.gear))


@router.post("/farm/till")
def farm_till(body: TileAction, user: User = Depends(rate_limit_user("farm_action")),
              db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, farming_service.till(db, user, body.x, body.y, body.tile_x, body.tile_y))


@router.post("/farm/plant")
def farm_plant(body: PlantAction, user: User = Depends(rate_limit_user("farm_action")),
               db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(
        db, user, farming_service.plant(db, user, body.x, body.y, body.tile_x, body.tile_y, body.crop_id)
    )


@router.post("/farm/water")
def farm_water(body: TileAction, user: User = Depends(rate_limit_user("farm_action")),
               db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, farming_service.water(db, user, body.x, body.y, body.tile_x, body.tile_y))


@router.post("/farm/harvest")
def farm_harvest(body: TileAction, user: User = Depends(rate_limit_user("farm_action")),
                 db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, farming_service.harvest(db, user, body.x, body.y, body.tile_x, body.tile_y))


# ---------- Cửa hàng ----------
@router.post("/shop/buy")
def shop_buy(body: BuyOrder, user: User = Depends(rate_limit_user("shop")),
             db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(
        db, user, shop_service.buy(db, user, body.x, body.y, body.shop_id, body.item_code, body.quantity, body.deliver)
    )


@router.post("/shop/sell")
def shop_sell(body: ShopOrder, user: User = Depends(rate_limit_user("shop")),
              db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(
        db, user, shop_service.sell(db, user, body.x, body.y, body.shop_id, {body.item_code: body.quantity})
    )


@router.post("/shop/sell-many")
def shop_sell_many(body: SellOrder, user: User = Depends(rate_limit_user("shop")),
                   db: Session = Depends(get_db)) -> dict[str, Any]:
    return _with_character(db, user, shop_service.sell(db, user, body.x, body.y, body.shop_id, body.items))
