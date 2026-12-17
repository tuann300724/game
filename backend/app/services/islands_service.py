"""Đảo riêng & Sảnh chính: đi thuyền qua lại, ngắm đảo người khác (chỉ xem).

- Mỗi người chơi có một đảo riêng (khuôn data/home_island.json) với nhà, ruộng, ao cá. Không ai khác lên được.
- Sảnh chính (data/world.json) là nơi gặp nhau, chat, mua bán, nhận nhiệm vụ.
- Ở Sảnh, đứng gần một người chơi khác thì được "ngắm đảo" của họ: server trả ảnh chụp trạng thái
  (ruộng, ngoại thất nhà) — chỉ để xem, không có thao tác nào lên đảo đó.
"""
from __future__ import annotations

import math
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Character, FarmPlot, House, PlacedFurniture, User
from app.services import character_service, clock, garden_service, pond_service
from app.services.environment import WeatherTimeline
from app.services.errors import GameError
from app.services.farming_service import _settle_plot, plot_view
from app.services.game_data import HUB_MAP, get_game_data
from app.services.interaction import begin_action, distance_to_rect
from app.services.progress_service import record


def _near_dock(character: Character) -> str | None:
    """Bản đồ đích của bến thuyền mà nhân vật đang đứng gần (None nếu không gần bến nào)."""
    data = get_game_data()
    world = character_service.map_of(character)
    s = world.tile_size
    for dock in world.docks:
        if distance_to_rect(character.pos_x, character.pos_y, dock.x * s, dock.y * s, dock.w * s, dock.h * s) \
                <= data.islands.dock_reach_px:
            return dock.to
    return None


def travel(db: Session, user: User, x: float, y: float, to: str) -> dict[str, Any]:
    """Đi thuyền sang bản đồ khác. Server kiểm tra vị trí đứng ở bến rồi mới đổi bản đồ."""
    data = get_game_data()
    target = data.map(to)
    if target is None:
        raise GameError("UNKNOWN_MAP", "Không có bến nào đi tới nơi đó.", 422)
    ctx = begin_action(db, user, x, y, cooldown="travel")
    character = ctx.character
    if character.map_id == to:
        raise GameError("ALREADY_THERE", "Bạn đang ở đó rồi.", 409)
    if _near_dock(character) != to:
        raise GameError("NOT_AT_DOCK", "Hãy ra bến thuyền rồi mới đi được nhé.", 409)
    character.map_id = to
    character.pos_x, character.pos_y = target.arrival.x, target.arrival.y
    character.pos_updated_at = ctx.now
    db.commit()
    from app.websocket.hub import hub

    # Cập nhật luôn trạng thái realtime để lần ghi vị trí định kỳ không đè lên vị trí mới
    hub.teleport(character.id, to, target.arrival.x, target.arrival.y, ctx.now)
    where = "Sảnh chính" if to == HUB_MAP else "đảo nhà"
    return {"message": f"⛵ Đã tới {where}!", "map_id": to}


def _viewer_and_target_positions(viewer: Character, target: Character) -> tuple[tuple[float, float], tuple[float, float]] | None:
    """Vị trí hiện tại (ưu tiên vị trí realtime đã kiểm tra) của hai người, chỉ khi cả hai đang ở Sảnh."""
    from app.websocket.hub import hub

    out = []
    for c in (viewer, target):
        live = hub.live_position(c.id, c.map_id)
        out.append((live[0], live[1]) if live else (c.pos_x, c.pos_y))
    if viewer.map_id != HUB_MAP or target.map_id != HUB_MAP:
        return None
    return out[0], out[1]


def view_island(db: Session, user: User, target_id: int) -> dict[str, Any]:
    """Ảnh chụp đảo của người chơi khác (chỉ xem). Phải đang ở Sảnh và đứng gần người đó."""
    data = get_game_data()
    viewer = character_service.get_character(db, user)
    if viewer.id == target_id:
        raise GameError("OWN_ISLAND", "Đây là đảo của bạn — đi thuyền về nhà để xem nhé!", 409)
    target = db.get(Character, target_id)
    if target is None:
        raise GameError("NOT_FOUND", "Không tìm thấy người chơi này.", 404)
    positions = _viewer_and_target_positions(viewer, target)
    if positions is None:
        raise GameError("NOT_IN_HUB", "Chỉ ngắm đảo được khi cả hai đang ở Sảnh chính.", 409)
    (vx, vy), (tx, ty) = positions
    if math.hypot(vx - tx, vy - ty) > data.islands.view_reach_px:
        raise GameError("TOO_FAR", f"Lại gần {target.name} hơn để ngắm đảo nhé.", 409)

    now = clock.utcnow()
    timeline = WeatherTimeline(data.environment)
    raining = timeline.weather_at(now) == "rain"
    target_plots = list(db.scalars(select(FarmPlot).where(FarmPlot.character_id == target.id)))
    for plot in target_plots:
        _settle_plot(plot, now, timeline)  # tính tăng trưởng tới hiện tại (giống khi chủ đảo tự mở)
    db.commit()
    plots = [plot_view(p, now, raining) for p in target_plots]

    house = db.scalar(select(House).where(House.owner_id == target.id).order_by(House.id))
    house_out = None
    if house is not None:
        garden = [
            {"slot": p.x, "furniture_id": p.furniture_id}
            for p in db.scalars(select(PlacedFurniture).where(PlacedFurniture.house_id == house.id,
                                                              PlacedFurniture.layer == "garden"))
        ]
        house_out = {
            "template_id": house.template_id,
            "wall_color": house.wall_color,
            "roof_color": house.roof_color,
            "fence_style": house.fence_style,
            "mailbox_style": house.mailbox_style,
            "sign_text": house.sign_text,
            "lights_on": house.lights_on,
            "beauty_score": house.beauty_score,
            "garden": garden,
        }
    from app.services.house_service import _first_visit_today

    notices: list[dict[str, Any]] = []
    if _first_visit_today(viewer.id, target.id):  # nhiệm vụ "ngắm đảo": mỗi đảo tính 1 lần/ngày
        notices = record(db, viewer.id, "house_visited", 1, tags={"island": str(target.id)})
        db.commit()
    return {
        "owner": {"id": target.id, "name": target.name, "level": target.level,
                  "hair_color": target.hair_color, "shirt_color": target.shirt_color,
                  "gender": target.gender, "body_type": target.body_type,
                  "hair_style": target.hair_style, "outfit": target.outfit, "look": target.look or {}},
        "plots": plots,
        "beds": target.garden_beds,
        "devices": garden_service.devices_view(db, target.id, now),
        "house": house_out,
        "pond": pond_service.view(db, target),
        "notifications": notices,
    }
