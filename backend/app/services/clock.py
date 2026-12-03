"""Nguồn thời gian dùng chung — tách riêng để test có thể giả lập thời gian."""
from __future__ import annotations

from datetime import datetime, timezone


def utcnow() -> datetime:
    """Thời điểm hiện tại theo UTC, dạng naive (không tzinfo) để thống nhất giữa SQLite và PostgreSQL."""
    return datetime.now(timezone.utc).replace(tzinfo=None)
