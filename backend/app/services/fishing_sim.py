"""Mô phỏng minigame câu cá TẤT ĐỊNH — bản Python phải khớp từng phép tính với frontend/src/systems/fishingSim.js.

Server gửi seed lúc quăng cần; client chơi và chỉ gửi lại danh sách nhịp (tick) bấm/thả.
Server chạy lại đúng mô phỏng này để tự kết luận thắng/thua — client không thể khai "thắng" suông.
- Bước thời gian cố định 1/60 giây (không phụ thuộc tốc độ máy).
- Bộ sinh số ngẫu nhiên mulberry32 (chỉ dùng phép toán số nguyên 32-bit → giống hệt JS).
"""
from __future__ import annotations

from dataclasses import dataclass

TICK_HZ = 60
DT = 1 / TICK_HZ
MASK = 0xFFFFFFFF


def _imul(a: int, b: int) -> int:
    """Math.imul: 32 bit thấp của tích (xử lý trên biểu diễn không dấu)."""
    return (a * b) & MASK


class Mulberry32:
    def __init__(self, seed: int) -> None:
        self.a = seed & MASK

    def next(self) -> float:
        self.a = (self.a + 0x6D2B79F5) & MASK
        a = self.a
        t = _imul(a ^ (a >> 15), 1 | a)
        t = ((t + _imul(t ^ (t >> 7), 61 | t)) & MASK) ^ t
        return ((t ^ (t >> 14)) & MASK) / 4294967296


@dataclass
class MinigameParams:
    zone_size: float
    fish_speed: float
    progress_gain: float
    progress_loss: float
    rise_accel: float
    fall_accel: float
    max_speed: float
    start_progress: float
    slack_seconds: float
    limit_ticks: int


class Sim:
    """Một ván minigame; gọi step(holding) mỗi tick (giống createSim() bên JS)."""

    def __init__(self, seed: int, p: MinigameParams) -> None:
        self.p = p
        self.rng = Mulberry32(seed)
        self.zone_pos, self.zone_vel = 0.1, 0.0
        self.fish_pos, self.fish_target, self.retarget = 0.5, 0.5, 0.0
        self.progress = p.start_progress
        self.tick = 0
        self.inside = False
        # Dây chùng ngay từ đầu: phải giật cần (bấm lần đầu) thì mới bắt đầu tính tiến độ
        self.idle_ticks = int(p.slack_seconds * TICK_HZ) + 1
        self.slack = True
        self.result: str | None = None

    def step(self, holding: bool) -> str | None:
        if self.result:
            return self.result
        p = self.p
        self.zone_vel += (p.rise_accel if holding else -p.fall_accel) * DT
        self.zone_vel = max(-p.max_speed, min(p.max_speed, self.zone_vel))
        self.zone_pos += self.zone_vel * DT
        max_pos = 1 - p.zone_size
        if self.zone_pos < 0:
            self.zone_pos, self.zone_vel = 0.0, 0.0
        elif self.zone_pos > max_pos:
            self.zone_pos, self.zone_vel = max_pos, 0.0
        self.retarget -= DT
        if self.retarget <= 0:
            self.fish_target = 0.05 + self.rng.next() * 0.9
            self.retarget = (0.5 + self.rng.next() * 1.1) / p.fish_speed
        step = p.fish_speed * 0.6 * DT
        self.fish_pos += max(-step, min(step, self.fish_target - self.fish_pos))
        self.inside = self.zone_pos <= self.fish_pos <= self.zone_pos + p.zone_size
        self.idle_ticks = 0 if holding else self.idle_ticks + 1
        self.slack = self.idle_ticks > p.slack_seconds * TICK_HZ
        self.progress += (p.progress_gain if self.inside and not self.slack else -p.progress_loss) * DT
        self.tick += 1
        if self.progress >= 1:
            self.result = "win"
        elif self.progress <= 0 or self.tick >= p.limit_ticks:
            self.result = "lose"
        return self.result


def simulate(seed: int, p: MinigameParams, toggles: list[int]) -> tuple[str, int]:
    """Chạy lại ván chơi từ chuỗi nhịp đổi trạng thái giữ/thả. Trả về ("win"|"lose", số tick đã chạy).

    toggles: các tick (tăng dần) mà TẠI tick đó trạng thái "đang giữ" đảo ngược; ban đầu là không giữ.
    """
    sim = Sim(seed, p)
    holding = False
    ti = 0
    while sim.result is None:
        while ti < len(toggles) and toggles[ti] == sim.tick:
            holding = not holding
            ti += 1
        sim.step(holding)
    return sim.result, sim.tick
