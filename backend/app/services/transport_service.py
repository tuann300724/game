"""Xe buýt và tàu giữa làng với Thành phố Mây Xanh: mua vé ở trạm rồi lên xe trước khi vé hết hạn."""
from __future__ import annotations

import math
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.models import Character, TravelTicket, User
from app.services import clock
from app.services.character_service import get_character
from app.services.errors import GameError
from app.services.game_data import CITY_MAP, Station, TravelLine, get_game_data
from app.services.interaction import ActionContext, begin_action
from app.services.inventory_service import change_coins, lock_character


def _at_station(db: Session, user: User, x: float, y: float, cooldown: str | None) -> tuple[ActionContext, Station]:
    """Phải đứng ở trạm. Khóa nhân vật tới khi commit để hai lần bấm không mua hay dùng vé hai lần."""
    data = get_game_data()
    ctx = begin_action(db, user, x, y, cooldown=cooldown)
    character = ctx.character
    station = data.travel.station(character.map_id)
    door = data.maps[station.map].building_door(station.building) if station else None
    if door is None or math.hypot(character.pos_x - door[0], character.pos_y - door[1]) > data.travel.station_reach_px:
        raise GameError("NOT_AT_STATION", "Hãy ra trạm xe rồi mới đi được nhé.", 409)
    lock_character(db, character.id)
    db.refresh(character)
    return ctx, station


def _price(character: Character, line: TravelLine) -> int:
    """Hết tiền ở thành phố thì chuyến rẻ nhất chở miễn phí, để không ai bị kẹt lại."""
    cheapest = min(get_game_data().travel.lines, key=lambda i: i.price)
    return 0 if character.map_id == CITY_MAP and line is cheapest and character.coins < line.price else line.price


def _valid(db: Session, character: Character, now: datetime) -> list[TravelTicket]:
    return list(db.scalars(select(TravelTicket).where(
        TravelTicket.character_id == character.id, TravelTicket.from_map == character.map_id,
        TravelTicket.used_at.is_(None), TravelTicket.expires_at > now,
    ).order_by(TravelTicket.id)))


def _out(t: TravelTicket) -> dict[str, Any]:
    return {"id": t.id, "line": t.line, "to": t.to_map, "price": t.price, "expires_at": t.expires_at.isoformat() + "Z"}


def board(db: Session, user: User) -> dict[str, Any]:
    """Bảng ở trạm: các chuyến với giá cho mình và vé còn dùng được."""
    data = get_game_data()
    character = get_character(db, user)
    if data.travel.station(character.map_id) is None:
        raise GameError("NOT_AT_STATION", "Đảo nhà không có trạm xe. Đi thuyền ra Sảnh chính trước nhé.", 409)
    to = data.maps[data.travel.other(character.map_id).map]
    return {
        "to": {"map": to.map_id, "name": to.name},
        "ticket_minutes": data.travel.ticket_minutes,
        "lines": [i.model_dump() | {"price": _price(character, i), "base_price": i.price} for i in data.travel.lines],
        "tickets": [_out(t) for t in _valid(db, character, clock.utcnow())],
    }


def buy_ticket(db: Session, user: User, x: float, y: float, line_id: str) -> dict[str, Any]:
    data = get_game_data()
    line = data.travel.line(line_id)
    if line is None:
        raise GameError("UNKNOWN_LINE", "Không có chuyến này.", 422)
    ctx, station = _at_station(db, user, x, y, cooldown=None)
    character, now = ctx.character, ctx.now
    if any(t.line == line.id for t in _valid(db, character, now)):
        raise GameError("TICKET_EXISTS", "Bạn đang có vé chuyến này rồi, lên xe thôi!", 409)
    to, price = data.travel.other(station.map).map, _price(character, line)
    if price:
        change_coins(db, character, -price, "travel_ticket", ref=f"{line.id}:{station.map}>{to}")
    ticket = TravelTicket(character_id=character.id, line=line.id, from_map=station.map, to_map=to, price=price,
                          bought_at=now, expires_at=now + timedelta(minutes=data.travel.ticket_minutes))
    db.add(ticket)
    db.commit()
    paid = f"hết {price} xu" if price else "bác tài chở giúp, không lấy tiền"
    return {"message": f"Đã mua vé {line.name}, {paid}.", "ticket": _out(ticket)}


def ride(db: Session, user: User, x: float, y: float, ticket_id: int) -> dict[str, Any]:
    from app.websocket.hub import hub

    data = get_game_data()
    ctx, station = _at_station(db, user, x, y, cooldown="travel")
    character, now = ctx.character, ctx.now
    ticket = db.get(TravelTicket, ticket_id)
    if ticket is None or ticket.character_id != character.id:
        raise GameError("NO_TICKET", "Bạn chưa có vé này.", 404)
    if ticket.from_map != station.map:
        raise GameError("WRONG_STATION", "Vé này đi từ trạm khác.", 409)
    if ticket.used_at is None and ticket.expires_at <= now:
        raise GameError("TICKET_EXPIRED", "Vé đã hết hạn, bạn mua vé mới giúp nhé.", 409)
    hit = db.execute(update(TravelTicket).where(TravelTicket.id == ticket.id, TravelTicket.used_at.is_(None)).values(used_at=now),
                     execution_options={"synchronize_session": False})
    if not hit.rowcount:
        raise GameError("TICKET_USED", "Vé này dùng rồi.", 409)
    target = data.maps[ticket.to_map]
    door = target.building_door(data.travel.other(station.map).building)
    character.map_id = target.map_id
    character.pos_x, character.pos_y = door[0], door[1] + target.tile_size / 2
    character.pos_updated_at = now
    line = data.travel.line(ticket.line) or data.travel.lines[0]
    db.commit()
    hub.teleport(character.id, character.map_id, character.pos_x, character.pos_y, now)
    return {"message": f"{line.icon} Đã tới {target.name}!", "map_id": target.map_id, "line": line.id, "ride_seconds": line.ride_seconds}
