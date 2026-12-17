"""Schema cho các hành động trong thế giới (giai đoạn 3)."""
from __future__ import annotations

import math
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class PositionedAction(BaseModel):
    """Mọi hành động đều gửi kèm vị trí hiện tại; server kiểm tra như khi lưu vị trí."""

    x: float
    y: float

    @field_validator("x", "y")
    @classmethod
    def _finite(cls, v: float) -> float:
        if not math.isfinite(v):
            raise ValueError("Tọa độ phải là số hữu hạn")
        return v


class TeleportRequest(BaseModel):
    """Chỉ nhận nơi đến. Gửi kèm tọa độ là bị từ chối: server tự lấy điểm đến từ data/."""

    model_config = ConfigDict(extra="forbid")

    to: str = Field(min_length=1, max_length=32)


class TileAction(PositionedAction):
    tile_x: int = Field(ge=0, le=10_000)
    tile_y: int = Field(ge=0, le=10_000)


class PlantAction(TileAction):
    crop_id: str = Field(min_length=1, max_length=32)


class GearAction(TileAction):
    gear: str = Field(min_length=1, max_length=32)


class GardenBuy(PositionedAction):
    item_code: str = Field(min_length=1, max_length=64)
    quantity: int = Field(ge=1, le=99)


class GardenSell(PositionedAction):
    items: dict[str, int] = Field(min_length=1, max_length=200)


class CastRequest(PositionedAction):
    """Quăng cần: server tự tính điểm rơi từ vị trí, hướng và lực."""

    facing: Literal["up", "down", "left", "right"]
    power: float = Field(ge=0, le=1)
    bait: str = Field(min_length=1, max_length=32)
    # Client đặt mới cho mỗi lần quăng và giữ nguyên khi gửi lại vì mất mạng
    request_id: str = Field(min_length=8, max_length=36)


class RodAction(PositionedAction):
    level: int = Field(ge=1, le=100)


class TackleAction(PositionedAction):
    tackle: str = Field(min_length=1, max_length=24)


class EquipRequest(BaseModel):
    rod_level: int | None = Field(default=None, ge=1, le=100)
    bait: str | None = Field(default=None, min_length=1, max_length=32)


class ReelRequest(BaseModel):
    session_id: str = Field(min_length=1, max_length=36)
    # Client chỉ gửi các tick bấm/thả; server tự chạy lại minigame từ seed để biết thắng/thua.
    # Không gửi kết quả, loài cá, kích thước hay giá.
    toggles: list[int] = Field(default_factory=list, max_length=4000)


class ShopOrder(PositionedAction):
    shop_id: str = Field(min_length=1, max_length=32)
    item_code: str = Field(min_length=1, max_length=64)
    quantity: int = Field(ge=1, le=99)


class SellOrder(PositionedAction):
    """Bán nhiều loại một lần: {mã món: số lượng}."""

    shop_id: str = Field(min_length=1, max_length=32)
    items: dict[str, int] = Field(min_length=1, max_length=200)


class BuyOrder(ShopOrder):
    deliver: bool = False  # gửi về kho ở nhà (có phí)


class TravelAction(PositionedAction):
    """Đi thuyền: "home" = về đảo riêng, "hub" = ra Sảnh chính."""
    to: str = Field(pattern=r"^(home|hub)$")
