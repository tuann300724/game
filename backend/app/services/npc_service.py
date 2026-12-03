"""NPC đi tuần theo đường vòng — vị trí là hàm tất định của thời gian thực.

Server và client cùng tính được vị trí NPC từ cùng một công thức và cùng đồng hồ (client đồng bộ
giờ server qua /world/environment), nên server kiểm tra được người chơi có thật sự đứng gần NPC không.
"""
from __future__ import annotations

import math
from datetime import datetime

from app.services.game_data import NpcDef

_EPOCH = datetime(1970, 1, 1)


def epoch_seconds(now: datetime) -> float:
    return (now - _EPOCH).total_seconds()


def npc_position(npc: NpcDef, t_seconds: float, tile: int) -> tuple[float, float, str]:
    """(x, y, hướng) của NPC tại thời điểm t (giây kể từ 1970, UTC)."""
    pts = [(x * tile + tile / 2, y * tile + tile / 2) for x, y in npc.path]
    loop = [*pts, pts[0]]
    segs = [(a, b, math.hypot(b[0] - a[0], b[1] - a[1])) for a, b in zip(loop, loop[1:])]
    total = sum(length for _, _, length in segs)
    if total <= 0:
        return pts[0][0], pts[0][1], "down"
    d = (t_seconds * npc.speed_px_per_sec) % total
    for a, b, length in segs:
        if d <= length and length > 0:
            k = d / length
            dx, dy = b[0] - a[0], b[1] - a[1]
            facing = ("right" if dx > 0 else "left") if abs(dx) > abs(dy) else ("down" if dy > 0 else "up")
            return a[0] + dx * k, a[1] + dy * k, facing
        d -= length
    return pts[0][0], pts[0][1], "down"
