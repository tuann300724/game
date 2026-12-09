"""Schema cho nhà ở & nội thất (giai đoạn 4)."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.actions import PositionedAction


class BuyHouse(PositionedAction):
    lot_index: int = Field(ge=0, le=1000)
    template_id: str = Field(min_length=1, max_length=32)


class UpgradeHouse(PositionedAction):
    template_id: str = Field(min_length=1, max_length=32)


class BuyFurniture(PositionedAction):
    furniture_id: str = Field(min_length=1, max_length=64)
    quantity: int = Field(ge=1, le=99)


class FurnitureOp(BaseModel):
    """Một thao tác trong lần "Lưu".

    place: đặt món mới từ kho (temp_id do client tự đặt để các thao tác sau tham chiếu)
    move:  di chuyển/xoay/đổi tầng một món đã đặt (id = id DB hoặc temp_id)
    store: cất món đã đặt vào kho
    sell:  bán một món đang ở trong kho (furniture_id)
    """

    op: Literal["place", "move", "store", "sell"]
    id: int | str | None = None
    temp_id: str | None = Field(default=None, max_length=40)
    furniture_id: str | None = Field(default=None, max_length=64)
    floor: int = Field(default=0, ge=0, le=10)
    layer: Literal["rug", "floor", "top", "wall"] = "floor"
    x: int = Field(default=0, ge=-100, le=100)
    y: int = Field(default=0, ge=-100, le=100)
    rotation: int = Field(default=0, ge=0, le=3)


class SaveInterior(BaseModel):
    ops: list[FurnitureOp] = Field(default_factory=list, max_length=1000)
    floor_style: str | None = Field(default=None, max_length=32)
    wallpaper: str | None = Field(default=None, max_length=32)
    lighting: str | None = Field(default=None, max_length=32)
    lights_on: bool | None = None
    fixtures: dict[str, str] | None = Field(default=None, max_length=40)  # id thiết bị cố định → kiểu dáng


class ChangeFloor(BaseModel):
    floor: int = Field(ge=0, le=10)


class UseFixture(BaseModel):
    item_code: str | None = Field(default=None, max_length=64)  # món đem nấu ở bếp


class SaveExterior(PositionedAction):
    wall_color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    roof_color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    fence_style: str = Field(max_length=32)
    mailbox_style: str = Field(max_length=32)
    sign_text: str = Field(default="", max_length=80)
    garden: list[str | None] = Field(default_factory=list, max_length=16)


class SetAccess(BaseModel):
    access: Literal["private", "friends", "public"]


class LayoutName(BaseModel):
    name: str = Field(default="", max_length=80)


class GuestbookPost(BaseModel):
    message: str = Field(min_length=1, max_length=1000)


class FriendRequest(BaseModel):
    name: str = Field(min_length=1, max_length=64)
