"""Rate limiter dạng token bucket, lưu trong bộ nhớ tiến trình.

Lưu ý: chỉ đúng khi chạy 1 tiến trình. Khi scale nhiều worker cần chuyển sang Redis.
"""
from __future__ import annotations

import math
import threading
import time
from dataclasses import dataclass

from app.services.errors import GameError
from app.services.game_data import get_game_data


def _monotonic() -> float:
    """Đồng hồ đơn điệu (tách hàm riêng để test thay thế được)."""
    return time.monotonic()


# Số bucket tối đa giữ trong bộ nhớ trước khi dọn bớt bucket cũ
_MAX_BUCKETS = 50_000


@dataclass
class _Bucket:
    tokens: float
    updated: float


class RateLimiter:
    def __init__(self) -> None:
        self._buckets: dict[str, _Bucket] = {}
        self._lock = threading.Lock()

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()

    def hit(self, rule_name: str, key: str) -> None:
        """Tiêu 1 token của bucket (rule_name, key). Ném GameError 429 nếu đã hết."""
        rule = get_game_data().actions.rate_limits.get(rule_name)
        if rule is None:
            raise RuntimeError(f"Không có rate limit tên '{rule_name}' trong data/actions.json")
        now = _monotonic()
        bucket_key = f"{rule_name}:{key}"
        with self._lock:
            bucket = self._buckets.get(bucket_key)
            if bucket is None:
                if len(self._buckets) >= _MAX_BUCKETS:
                    self._evict(now)
                bucket = _Bucket(tokens=float(rule.capacity), updated=now)
                self._buckets[bucket_key] = bucket
            else:
                elapsed = now - bucket.updated
                bucket.tokens = min(rule.capacity, bucket.tokens + elapsed * rule.refill_per_second)
                bucket.updated = now
            if bucket.tokens < 1:
                retry_after = math.ceil((1 - bucket.tokens) / rule.refill_per_second)
                raise GameError(
                    "RATE_LIMITED",
                    "Bạn thao tác nhanh quá, nghỉ tay một chút nhé!",
                    429,
                    details={"retry_after": retry_after},
                    headers={"Retry-After": str(retry_after)},
                )
            bucket.tokens -= 1

    def _evict(self, now: float) -> None:
        """Xóa các bucket không dùng trên 10 phút (gọi khi đang giữ lock)."""
        stale = [k for k, b in self._buckets.items() if now - b.updated > 600]
        for k in stale:
            del self._buckets[k]
        if len(self._buckets) >= _MAX_BUCKETS:
            self._buckets.clear()


rate_limiter = RateLimiter()


class CooldownTracker:
    """Cooldown theo (hành động, nhân vật), thời lượng lấy từ data/actions.json → cooldowns_seconds."""

    def __init__(self) -> None:
        self._ready: dict[str, float] = {}
        self._lock = threading.Lock()

    def reset(self) -> None:
        with self._lock:
            self._ready.clear()

    def hit(self, action: str, character_id: int) -> None:
        seconds = get_game_data().actions.cooldowns_seconds.get(action)
        if seconds is None:
            raise RuntimeError(f"Không có cooldown '{action}' trong data/actions.json")
        now = _monotonic()
        key = f"{action}:{character_id}"
        with self._lock:
            ready = self._ready.get(key, 0.0)
            if now < ready:
                wait = round(ready - now, 2)
                raise GameError(
                    "COOLDOWN",
                    "Chậm lại chút nhé, thao tác này đang hồi.",
                    429,
                    details={"retry_after": wait},
                )
            if len(self._ready) >= _MAX_BUCKETS:
                self._ready = {k: v for k, v in self._ready.items() if v > now}
            self._ready[key] = now + seconds

    def scale(self, action: str, character_id: int, mult: float) -> None:
        """Nhân cooldown vừa bấm với mult (mệt thì chậm hơn, kỹ năng cao thì nhanh hơn)."""
        seconds = get_game_data().actions.cooldowns_seconds[action]
        key = f"{action}:{character_id}"
        with self._lock:
            self._ready[key] = max(self._ready.get(key, 0.0), _monotonic()) + seconds * (mult - 1)


cooldowns = CooldownTracker()
