"""Dùng thiết bị cố định trong nhà (vòi sen, bồn tắm, bếp) và lên xuống cầu thang."""
from __future__ import annotations

import math
from typing import Any

from sqlalchemy.orm import Session

from app.models import Character, House, User
from app.services import vitals_service
from app.services.character_service import get_character
from app.services.errors import GameError
from app.services.game_data import HOME_MAP, HouseTemplate, get_game_data
from app.services.house_rules import CELL_PX
from app.services.house_service import _require_house, _require_view, _template
from app.services.inventory_service import remove_item


def _inside(character: Character, house: House) -> Any:
    """Người chơi phải đang ở trong nhà của mình. Trả về peer realtime (None nếu không nối WebSocket)."""
    from app.websocket.hub import hub

    peer = hub.peers.get(character.id)
    if (peer.scene != f"house:{house.id}") if peer else character.map_id != HOME_MAP:
        raise GameError("NOT_AT_HOME", "Hãy vào nhà của bạn trước nhé.", 409)
    return peer


def _landing(template: HouseTemplate, floor: int, origin: int) -> tuple[float, float]:
    """Chân cầu thang (px) khi từ tầng origin tới tầng floor."""
    stairs = min((f for f in template.floors[floor].fixtures if f.to is not None), key=lambda f: abs(f.to - origin))
    return (stairs.x + 0.5) * CELL_PX, (stairs.y + template.fixture_size("stairs")[1] + 0.5) * CELL_PX


def _standing_in(db: Session, character: Character) -> tuple[House, Any]:
    """Căn nhà đang đứng bên trong (nhà mình hoặc nhà đang ghé thăm) và peer realtime."""
    from app.websocket.hub import hub

    peer = hub.peers.get(character.id)
    if peer and peer.scene.startswith("house:"):
        house = _require_view(db, character.id, int(peer.scene.split(":", 1)[1]))
        return house, peer
    house = _require_house(db, character.id)
    return house, _inside(character, house)


def change_floor(db: Session, user: User, floor: int) -> dict[str, Any]:
    character = get_character(db, user)
    house, peer = _standing_in(db, character)
    template = _template(house.template_id)
    if not 0 <= floor < len(template.floors) or len(template.floors) == 1:
        raise GameError("BAD_FLOOR", "Nhà không có tầng này.", 409)
    origin = peer.house_floor if peer else 0
    if peer and floor == origin:
        raise GameError("SAME_FLOOR", "Bạn đang ở tầng này rồi.", 409)
    vitals_service.snapshot(db, character)  # chốt độ ướt/ấm ở chỗ cũ trước khi đổi tầng
    x, y = _landing(template, floor, origin)
    if peer:
        peer.house_floor, peer.x, peer.y, peer.dirty = floor, x, y, True
    return {"floor": floor, "x": x, "y": y}


def use_fixture(db: Session, user: User, fixture_id: str, item_code: str | None) -> dict[str, Any]:
    data = get_game_data()
    character = get_character(db, user)
    house = _require_house(db, character.id)
    template = _template(house.template_id)
    if fixture_id not in template.fixtures():
        raise GameError("UNKNOWN_FIXTURE", "Nhà không có thiết bị này.", 404)
    floor, fixture = template.fixtures()[fixture_id]
    kind = data.housing.fixture_types[fixture.type]
    if kind.use is None:
        raise GameError("NOT_USABLE", f"{kind.name} chưa dùng được.", 409)
    peer = _inside(character, house)
    if peer:
        w, h = kind.size
        away = math.hypot(peer.x - (fixture.x + w / 2) * CELL_PX, peer.y - (fixture.y + h / 2) * CELL_PX)
        if peer.house_floor != floor or away > data.housing.fixture_reach_px:
            raise GameError("TOO_FAR", f"Hãy lại gần {kind.name.lower()} hơn nhé.", 409)
    stamina, inventory, message = kind.use.stamina, [], kind.use.message
    item = None
    if kind.use.cooks:
        item = data.items.get(item_code or "")
        if item is None or item.category not in ("crop", "fish"):
            raise GameError("NOT_COOKABLE", "Chọn một món nông sản hoặc cá trong túi để nấu nhé.", 422)
        food = data.vitals.food
        stamina += min(food.max, food.base + item.sell_price * food.per_price) * kind.use.food_mult
        message = f"{item.name} nấu chín. {message}"
    gained = vitals_service.use_device(db, character, fixture.type, kind.name, kind.use, stamina)
    if item:
        inventory = [{"item_code": item.code, "quantity": remove_item(db, character.id, item.code, 1)}]
    db.commit()
    return {"message": message + (f" (+{gained}⚡)" if gained else ""), "inventory": inventory,
            "cooldown_seconds": round(kind.use.cooldown_minutes * 60), "vitals": vitals_service.snapshot(db, character)}
