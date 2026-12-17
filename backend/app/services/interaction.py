"""Khung chung cho mọi hành động trong thế giới.

Mỗi hành động (quăng cần, cuốc đất, mua bán...) gửi kèm vị trí hiện tại của client.
Server kiểm tra vị trí đó bằng đúng luật di chuyển (evaluate_move), cập nhật nếu hợp lệ,
rồi dùng vị trí ĐÃ CHẤP NHẬN để kiểm tra khoảng cách tới mục tiêu.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Character, User
from app.services import clock
from app.services.character_service import apply_move, evaluate_move, get_character
from app.services.errors import GameError
from app.services.rate_limit import cooldowns


@dataclass
class ActionContext:
    character: Character
    now: datetime


_MAP_REQUIRED_MESSAGES = {
    "home": "Việc này chỉ làm được trên đảo nhà của bạn. Ra bến thuyền để về nhé!",
    "hub": "Việc này chỉ làm được ở Sảnh chính. Ra bến thuyền để đi nhé!",
    "city": "Việc này chỉ làm được ở Thành phố Mây Xanh. Ra trạm xe trong làng để đi nhé!",
    "marsh": "Việc này chỉ làm được ở Đầm Sương Lam. Ra trạm xe trong làng để đi đò nhé!",
    "harbor": "Việc này chỉ làm được ở Cảng Hải Đăng. Ra trạm xe trong làng hoặc ga thành phố để đi nhé!",
}


def begin_action(
    db: Session, user: User, x: float, y: float, cooldown: str | None, map_id: str | None = None
) -> ActionContext:
    """Khóa nhân vật (FOR UPDATE trên PostgreSQL), kiểm tra bản đồ, đồng bộ vị trí và áp cooldown.

    map_id: hành động chỉ hợp lệ trên bản đồ này ("home" = đảo riêng, "hub" = Sảnh chính).
    """
    get_character(db, user)  # đảm bảo có nhân vật + sửa vị trí hỏng nếu có
    character = db.scalar(select(Character).where(Character.user_id == user.id).with_for_update())
    if character is None:
        raise GameError("NO_CHARACTER", "Bạn chưa tạo nhân vật.", 404)
    if map_id is not None and character.map_id != map_id:
        raise GameError("WRONG_MAP", _MAP_REQUIRED_MESSAGES.get(map_id, "Không làm được việc này ở đây."), 409)
    now = clock.utcnow()
    # Đang online qua WebSocket: vị trí đã kiểm tra trong hub mới hơn DB (DB chỉ được ghi định kỳ)
    from app.websocket.hub import hub

    live = hub.live_position(character.id, character.map_id)
    if live is not None and live[2] >= character.pos_updated_at:
        character.pos_x, character.pos_y, character.pos_updated_at = live
    reason = evaluate_move(character, x, y, now)
    if reason is not None:
        raise GameError(
            "POSITION_REJECTED",
            f"Máy chủ không chấp nhận vị trí của bạn: {reason}",
            409,
            details={"x": character.pos_x, "y": character.pos_y},
        )
    if (x, y) != (character.pos_x, character.pos_y):
        apply_move(character, x, y, now)
    if cooldown:
        cooldowns.hit(cooldown, character.id)
    return ActionContext(character=character, now=now)


def distance_to_rect(px: float, py: float, left: float, top: float, width: float, height: float) -> float:
    """Khoảng cách từ điểm tới hình chữ nhật (0 nếu điểm nằm trong)."""
    dx = max(left - px, 0.0, px - (left + width))
    dy = max(top - py, 0.0, py - (top + height))
    return math.hypot(dx, dy)
