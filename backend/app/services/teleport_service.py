"""Nút dịch chuyển: đứng ở đâu cũng sang được đảo khác, luôn xuất hiện ở khu trung tâm (center trong file bản đồ).

Client chỉ gửi nơi đến. Giá, hồi chiêu, điểm xuất hiện đều do server quyết (data/travel.json → teleport).
"""
from __future__ import annotations

import math
import threading
import time
from datetime import timedelta
from typing import Any

from sqlalchemy import update
from sqlalchemy.orm import Session

from app.models import Character, FishingSession, User
from app.services import clock, jobs_service, vitals_service
from app.services.character_service import get_character, teleport_ready_at
from app.services.environment import environment_payload
from app.services.errors import GameError
from app.services.game_data import HOME_MAP, get_game_data
from app.services.inventory_service import change_coins, lock_character
from app.services.movement import dynamic_blocked, path_exists, tile_open

# Chỗ vừa xếp cho người khác, giữ vài giây vì người đó có thể chưa kịp hiện lên trong hub
_RESERVE_SECONDS = 5.0
_reserved: dict[tuple[str, int, int], float] = {}
_spot_lock = threading.Lock()


def landing_tiles(map_id: str) -> list[tuple[int, int]]:
    """Các ô đứng được quanh center, gần nhất trước; từ center phải đi bộ tới được ngay (không bị tường ngăn)."""
    data = get_game_data()
    world, r = data.maps[map_id], data.travel.teleport.spread_tiles
    center = (world.center.x, world.center.y)
    cx, cy = (int(v // world.tile_size) for v in center)
    blocked = dynamic_blocked()
    tiles = [(cx + dx, cy + dy) for dx in range(-r, r + 1) for dy in range(-r, r + 1) if math.hypot(dx, dy) <= r]
    tiles.sort(key=lambda t: math.hypot(t[0] - cx, t[1] - cy))
    return [t for t in tiles if tile_open(world, *t, blocked) and path_exists(world, center, world.tile_center(*t), r * 2, blocked)]


def _pick_spot(character_id: int, map_id: str) -> tuple[float, float]:
    """Chỗ trống gần center nhất. Đảo nhà chỉ có mình nên luôn là center."""
    from app.websocket.hub import hub

    world = get_game_data().maps[map_id]
    if map_id == HOME_MAP:
        return world.center.x, world.center.y
    tiles = landing_tiles(map_id)
    now = time.monotonic()
    with _spot_lock:
        for key in [k for k, until in _reserved.items() if until <= now]:
            del _reserved[key]
        others = [(p.x, p.y) for p in list(hub.peers.values())
                  if p.character_id != character_id and p.map_id == map_id and p.scene == "island"]
        free = [t for t in tiles if (map_id, *t) not in _reserved
                and all(math.dist(world.tile_center(*t), o) >= world.tile_size * 0.75 for o in others)]
        # Đông quá hết chỗ: đứng chung ô với người tới trước
        tile = (free or tiles)[0]
        _reserved[(map_id, *tile)] = now + _RESERVE_SECONDS
    return world.tile_center(*tile)


def _price(character: Character, to: str) -> int:
    return 0 if character.map_id == to else get_game_data().travel.teleport.prices[to]


def board(db: Session, user: User) -> dict[str, Any]:
    """Bảng chọn nơi đến: giá cho mình, thời tiết, số người đang ở đó, chuyến giao hàng đang dở."""
    from app.websocket.hub import hub

    data, now = get_game_data(), clock.utcnow()
    character = get_character(db, user)
    weather = environment_payload(now, data.environment)["weather"]
    delivery = jobs_service.active_delivery(db, character.id, now)
    peers = list(hub.peers.values())
    out = {
        "places": [{
            "to": map_id,
            "name": data.maps[map_id].name,
            "price": _price(character, map_id),
            "here": character.map_id == map_id,
            "online": None if map_id == HOME_MAP else sum(p.map_id == map_id for p in peers),
            "weather": {**weather, "temperature": vitals_service.outdoor_temperature(now, map_id)},
        } for map_id in data.travel.teleport.prices],
        "ready_at": teleport_ready_at(character),
        "delivery": delivery and {"id": delivery.id, "to": delivery.task["to"], "parcel": delivery.task["parcel"],
                                  "expires_at": delivery.expires_at.isoformat() + "Z"},
    }
    db.commit()
    return out


def teleport(db: Session, user: User, to: str) -> dict[str, Any]:
    from app.websocket.hub import hub

    data = get_game_data()
    cfg = data.travel.teleport
    if data.zones.is_sea(get_character(db, user).map_id):
        raise GameError("ON_TRIP", "Đang ở giữa biển, cổng không mở được. Quay về bến trước nhé.", 409)
    if to not in cfg.prices:
        raise GameError("UNKNOWN_MAP", "Không dịch chuyển tới nơi đó được.", 422)
    character = get_character(db, user)
    # Khóa tới khi commit: bấm liên tiếp thì lần sau đọc được hồi chiêu của lần trước
    lock_character(db, character.id)
    db.refresh(character)
    now = clock.utcnow()
    if character.teleported_at is not None:
        wait = (character.teleported_at + timedelta(seconds=cfg.cooldown_seconds) - now).total_seconds()
        if wait > 0:
            raise GameError("TELEPORT_COOLDOWN", f"Cổng dịch chuyển đang hồi, đợi {math.ceil(wait)} giây nữa nhé.", 429,
                            details={"retry_after": round(wait, 2), "ready_at": teleport_ready_at(character)})
    if jobs_service.active_delivery(db, character.id, now) is not None:
        raise GameError("JOB_ACTIVE", "Bạn đang giao hàng. Giao xong hoặc hủy việc rồi mới dịch chuyển được nhé.", 409)
    price = _price(character, to)
    if price > character.coins:
        raise GameError("NOT_ENOUGH_COINS", f"Còn thiếu {price - character.coins} xu.", 409,
                        details={"need": price, "have": character.coins})
    target = data.maps[to]
    hub.freeze(character.id)
    try:
        now = clock.utcnow()  # sau khi ngưng nhận gói vị trí, nên luôn mới hơn mọi vị trí đang chờ ghi
        if price:
            change_coins(db, character, -price, "teleport", ref=f"{character.map_id}>{to}")
        # Lượt câu bỏ dở ở chỗ cũ không kéo được từ chỗ mới
        db.execute(update(FishingSession).where(FishingSession.character_id == character.id, FishingSession.status == "active")
                   .values(status="cancelled", resolved_at=now))
        character.map_id = to
        character.pos_x, character.pos_y = _pick_spot(character.id, to)
        character.pos_updated_at = character.teleported_at = now
        db.commit()
    except BaseException:
        hub.freeze(character.id, False)
        raise
    hub.teleport(character.id, to, character.pos_x, character.pos_y, now, show=True)
    return {"message": f"Đã tới {target.name}!", "map_id": to, "price": price}
