"""Cấu hình pytest: database SQLite trong bộ nhớ, tắt auto-migrate, đồng hồ giả lập."""
from __future__ import annotations

import os
import sys
from collections.abc import Generator
from datetime import datetime, timedelta
from pathlib import Path

# Phải đặt biến môi trường TRƯỚC khi import app
os.environ["DATABASE_URL"] = "sqlite://"
os.environ["AUTO_MIGRATE"] = "false"
os.environ["ENVIRONMENT"] = "test"
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402

import app.models  # noqa: E402,F401
from app.database import Base, get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.services import clock as clock_module  # noqa: E402
from app.services import rate_limit  # noqa: E402
from app.services.clock import utcnow  # noqa: E402
from app.services.rate_limit import cooldowns, rate_limiter  # noqa: E402


class FakeClock:
    """Đồng hồ điều khiển được, để test cooldown/tốc độ mà không phải sleep."""

    def __init__(self) -> None:
        self.start: datetime = utcnow()
        self.now: datetime = self.start

    def __call__(self) -> datetime:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += timedelta(seconds=seconds)

    def monotonic(self) -> float:
        """Đồng hồ đơn điệu giả cho rate limit/cooldown (chạy cùng nhịp với now)."""
        return 1000.0 + (self.now - self.start).total_seconds()


@pytest.fixture()
def clock(monkeypatch: pytest.MonkeyPatch) -> FakeClock:
    fake = FakeClock()
    # Mọi service gọi clock.utcnow() lúc chạy, nên vá một chỗ là đủ
    monkeypatch.setattr(clock_module, "utcnow", fake)
    monkeypatch.setattr(rate_limit, "_monotonic", fake.monotonic)
    return fake


@pytest.fixture()
def client(clock: FakeClock) -> Generator[TestClient, None, None]:
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    TestingSession = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

    def _get_db() -> Generator:
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _get_db
    rate_limiter.reset()
    cooldowns.reset()
    from app.services.auth_service import login_guard

    login_guard.reset()
    from app.services.movement import set_dynamic_blocked

    set_dynamic_blocked(set())
    from app.services import house_service

    house_service._visits.clear()
    with TestClient(app) as c:
        # Cho test truy cập DB trực tiếp (đặt xu/cấp, kiểm tra kết quả)
        c.session_factory = TestingSession  # type: ignore[attr-defined]
        yield c
    app.dependency_overrides.clear()
    engine.dispose()


def place(client: TestClient, character_id: int, map_id: str, x: float, y: float) -> None:
    """Đặt nhân vật thẳng vào một bản đồ/vị trí (thay cho việc đi bộ/đi thuyền dài dòng trong test)."""
    from app.models import Character
    from app.services import clock as game_clock

    with client.session_factory() as s:
        c = s.get(Character, character_id)
        c.map_id, c.pos_x, c.pos_y, c.pos_updated_at = map_id, x, y, game_clock.utcnow()
        s.commit()
