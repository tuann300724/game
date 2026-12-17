"""Kết nối database và session SQLAlchemy 2.0."""
from __future__ import annotations

from collections.abc import Generator

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings


class Base(DeclarativeBase):
    """Lớp gốc cho mọi model."""


def build_engine(url: str) -> Engine:
    """Tạo engine; với SQLite thì bật foreign key và cho phép dùng đa luồng."""
    connect_args: dict[str, object] = {}
    if url.startswith("sqlite"):
        connect_args["check_same_thread"] = False
    # PostgreSQL: đủ kết nối cho các luồng chạy cùng lúc (mặc định 5+10 hơi ít khi đông người)
    pool = {} if url.startswith("sqlite") else {"pool_size": 10, "max_overflow": 20, "pool_recycle": 1800}
    engine = create_engine(url, connect_args=connect_args, pool_pre_ping=True, **pool)

    if url.startswith("sqlite"):

        @event.listens_for(engine, "connect")
        def _sqlite_pragmas(dbapi_conn, _record) -> None:  # type: ignore[no-untyped-def]
            cursor = dbapi_conn.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.close()

    return engine


engine: Engine = build_engine(get_settings().database_url)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db() -> Generator[Session, None, None]:
    """Dependency FastAPI: mở một session cho mỗi request và luôn đóng lại."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
