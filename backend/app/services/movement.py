"""Luật di chuyển thuần (không đụng DB) — dùng chung cho REST (lưu vị trí, hành động) và WebSocket.

Một bước di chuyển hợp lệ khi:
- điểm đến là ô đi được trên bản đồ (và không phải thân nhà người chơi đã mua),
- quãng đường không vượt quá tốc độ tối đa × thời gian trôi qua × hệ số dung sai + độ trượt,
  trong đó thời gian được chặn trần (max_elapsed_seconds) để không "tích" tốc độ khi đứng yên lâu,
- TỒN TẠI đường đi qua các ô đi được có độ dài nằm trong quãng đường cho phép
  (chặn nhảy qua mặt hồ, xuyên tường nhà...). Tìm bằng BFS trên lưới ô, giới hạn độ sâu.
"""
from __future__ import annotations

import math
import threading
from collections import deque

from app.services.game_data import MovementConfig, WorldConfig

# Ô bị chặn động (thân nhà đã mua) — cập nhật bởi house_service
_dynamic_blocked: frozenset[tuple[int, int]] = frozenset()
_lock = threading.Lock()

# Đường đi theo lưới 4 hướng dài hơn đường chéo thật: dư 20% + 1 ô (kèm dung sai tốc độ vẫn ≥ √2 × quãng đường thật)
PATH_SLACK_RATIO = 1.2
PATH_SLACK_TILES = 1


def set_dynamic_blocked(tiles: set[tuple[int, int]]) -> None:
    global _dynamic_blocked
    with _lock:
        _dynamic_blocked = frozenset(tiles)


def dynamic_blocked() -> frozenset[tuple[int, int]]:
    return _dynamic_blocked


def allowed_distance(elapsed_seconds: float, movement: MovementConfig) -> float:
    elapsed = min(max(0.0, elapsed_seconds), movement.max_elapsed_seconds)
    return movement.speed_px_per_sec * elapsed * movement.server_speed_tolerance + movement.server_slack_px


def tile_open(world: WorldConfig, tx: int, ty: int, blocked: frozenset[tuple[int, int]]) -> bool:
    ch = world.tile_char(tx, ty)
    return ch is not None and world.tiles[ch].walkable and (tx, ty) not in blocked


def path_exists(
    world: WorldConfig,
    start: tuple[float, float],
    end: tuple[float, float],
    max_steps: int,
    blocked: frozenset[tuple[int, int]],
) -> bool:
    """Có đường đi 4 hướng qua ô đi được, dài tối đa max_steps ô, từ ô chứa start tới ô chứa end không."""
    s = world.tile_size
    a = (int(start[0] // s), int(start[1] // s))
    b = (int(end[0] // s), int(end[1] // s))
    if a == b:
        return True
    if not tile_open(world, *a, blocked):
        # Ô xuất phát vừa bị chặn (vd. có người mua nhà đè lên chỗ đang đứng): không bắt lỗi oan
        return True
    if abs(a[0] - b[0]) + abs(a[1] - b[1]) > max_steps:
        return False
    seen = {a}
    frontier = deque([(a, 0)])
    while frontier:
        (x, y), d = frontier.popleft()
        if d >= max_steps:
            continue
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if (nx, ny) in seen:
                continue
            # Cắt nhánh không thể tới đích trong số bước còn lại
            if abs(nx - b[0]) + abs(ny - b[1]) > max_steps - d - 1:
                continue
            if (nx, ny) == b:
                return True
            if tile_open(world, nx, ny, blocked):
                seen.add((nx, ny))
                frontier.append(((nx, ny), d + 1))
    return False


def check_step(
    prev: tuple[float, float],
    new: tuple[float, float],
    elapsed_seconds: float,
    movement: MovementConfig,
    world: WorldConfig,
    speed_mult: float = 1.0,
) -> str | None:
    """Trả về None nếu bước đi hợp lệ, hoặc lý do từ chối (tiếng Việt). speed_mult < 1 khi mệt/ốm."""
    x, y = new
    if not (math.isfinite(x) and math.isfinite(y)):
        return "Tọa độ không hợp lệ."
    blocked = _dynamic_blocked
    s = world.tile_size
    if not world.is_walkable(x, y) or (int(x // s), int(y // s)) in blocked:
        return "Vị trí không đi được."
    budget = allowed_distance(elapsed_seconds * speed_mult, movement)
    if math.hypot(x - prev[0], y - prev[1]) > budget:
        return "Di chuyển quá nhanh."
    max_steps = int(budget * PATH_SLACK_RATIO / s) + PATH_SLACK_TILES
    if not path_exists(world, prev, new, max_steps, blocked):
        return "Đường đi bị chặn."
    return None
