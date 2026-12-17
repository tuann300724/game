"""Điểm khởi động FastAPI: API + phục vụ frontend tĩnh trên cùng một server."""
from __future__ import annotations

import asyncio
import logging
import mimetypes
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.config import BACKEND_DIR, get_settings
from app.routers import api_router
from app.routers.deps import client_ip
from app.services.errors import GameError
from app.services.game_data import get_game_data
from app.services.rate_limit import rate_limiter
from app.websocket.hub import hub
from app.websocket.routes import router as ws_router

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("game")

# Windows đôi khi map .js sang text/plain trong registry -> trình duyệt chặn ES module
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")


def run_migrations() -> None:
    """Chạy `alembic upgrade head` bằng code để server tự cập nhật schema khi khởi động."""
    from alembic import command
    from alembic.config import Config

    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    # Không để Alembic cấu hình lại logging của uvicorn
    cfg.attributes["skip_logging"] = True
    command.upgrade(cfg, "head")


def _load_house_blocks() -> None:
    from app.database import SessionLocal
    from app.services.house_service import refresh_house_blocks

    try:
        with SessionLocal() as db:
            refresh_house_blocks(db)
    except Exception:  # DB chưa có bảng (chưa migrate) — luật di chuyển vẫn chạy, chỉ thiếu ô thân nhà
        logger.warning("Chưa đọc được danh sách nhà để chặn ô thân nhà", exc_info=True)


def _convert_houses() -> None:
    from app.database import SessionLocal
    from app.services.house_service import convert_legacy_houses

    with SessionLocal() as db:
        done, stored = convert_legacy_houses(db)
    if done:
        logger.info("Đã chuyển %s nhà sang nhà chia phòng, %s món không vừa được cất vào kho", done, stored)


def _bootstrap_admin() -> None:
    """ADMIN_USERNAME/ADMIN_PASSWORD trong .env → tạo sẵn tài khoản quản trị (nếu chưa có)."""
    settings = get_settings()
    if not settings.admin_username:
        return
    from app.database import SessionLocal
    from app.services.admin_service import bootstrap_admin_from_env

    try:
        with SessionLocal() as db:
            bootstrap_admin_from_env(db, settings.admin_username, settings.admin_password)
    except Exception:
        logger.warning("Không tạo được tài khoản admin lúc khởi động", exc_info=True)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    data = get_game_data()  # Nạp và kiểm tra data/ ngay — sai thì dừng luôn
    logger.info("Đã nạp số liệu game, phiên bản %s", data.version)
    if settings.auto_migrate:
        run_migrations()
        logger.info("Database đã ở phiên bản migration mới nhất")
        await asyncio.to_thread(_convert_houses)
    await asyncio.to_thread(_bootstrap_admin)
    await asyncio.to_thread(_load_house_blocks)  # thân nhà là vật cản cho luật di chuyển phía server
    hub.start()  # vòng tick realtime (WebSocket)
    try:
        yield
    finally:
        await hub.stop()  # ghi nốt vị trí người chơi đang online


_HTTP_MESSAGES: dict[int, tuple[str, str]] = {
    401: ("NOT_AUTHENTICATED", "Bạn cần đăng nhập."),
    403: ("FORBIDDEN", "Bạn không có quyền thực hiện thao tác này."),
    404: ("NOT_FOUND", "Không tìm thấy."),
    405: ("METHOD_NOT_ALLOWED", "Phương thức không được hỗ trợ."),
}


def create_app() -> FastAPI:
    settings = get_settings()
    docs = settings.show_docs
    app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        lifespan=lifespan,
        docs_url="/docs" if docs else None,
        redoc_url=None,
        openapi_url="/openapi.json" if docs else None,
    )

    app.add_middleware(GZipMiddleware, minimum_size=1000)  # mã nguồn và số liệu game nhẹ hơn nhiều khi chơi qua mạng
    if settings.cors_origin_list:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origin_list,
            allow_methods=["*"],
            allow_headers=["*"],
        )

    @app.middleware("http")
    async def global_rate_limit(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        """Giới hạn tổng số request API theo IP; file tĩnh không bị tính."""
        if request.url.path.startswith("/api/"):
            try:
                rate_limiter.hit("api_global", client_ip(request))
            except GameError as exc:
                return JSONResponse(exc.to_payload(), status_code=exc.status_code, headers=exc.headers)
        response = await call_next(request)
        if not request.url.path.startswith("/api/"):
            # Dev: luôn kiểm tra lại file tĩnh để sửa code là thấy ngay
            response.headers.setdefault("Cache-Control", "no-cache")
        return response

    @app.exception_handler(GameError)
    async def _game_error(_request: Request, exc: GameError) -> JSONResponse:
        return JSONResponse(exc.to_payload(), status_code=exc.status_code, headers=exc.headers)

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_request: Request, exc: RequestValidationError) -> JSONResponse:
        fields = [".".join(str(p) for p in err["loc"] if p != "body") for err in exc.errors()]
        # Lỗi từ validator tự viết có sẵn câu giải thích; "ctx" của nó giữ đối tượng ValueError nên không đổi sang JSON được
        said = [str(err["ctx"]["error"]) for err in exc.errors() if err["type"] == "value_error"]
        return JSONResponse(
            {
                "ok": False,
                "error_code": "VALIDATION_ERROR",
                "message": " ".join(said) or "Dữ liệu gửi lên không hợp lệ: " + ", ".join(f for f in fields if f),
                "details": {"errors": [{k: v for k, v in err.items() if k != "ctx"} for err in exc.errors()]},
            },
            status_code=422,
        )

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(_request: Request, exc: StarletteHTTPException) -> JSONResponse:
        code, message = _HTTP_MESSAGES.get(exc.status_code, ("HTTP_ERROR", str(exc.detail)))
        return JSONResponse(
            {"ok": False, "error_code": code, "message": message, "details": {}},
            status_code=exc.status_code,
        )

    @app.exception_handler(Exception)
    async def _unhandled(_request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Lỗi không mong muốn: %s", exc)
        return JSONResponse(
            {"ok": False, "error_code": "SERVER_ERROR", "message": "Máy chủ gặp sự cố, thử lại sau nhé.", "details": {}},
            status_code=500,
        )

    app.include_router(api_router)
    app.include_router(ws_router)  # /ws — phải đăng ký trước khi mount file tĩnh ở "/"

    # Phục vụ frontend ở "/" — mount cuối cùng để không che API
    if settings.frontend_dir.is_dir():
        admin_page = settings.frontend_dir / "admin.html"

        @app.get("/admin", include_in_schema=False)
        async def _admin_page() -> FileResponse:
            """Trang quản trị (tự kiểm tra quyền qua API; trang tĩnh không chứa dữ liệu nhạy cảm)."""
            return FileResponse(admin_page, headers={"Cache-Control": "no-cache"})

        app.mount("/", StaticFiles(directory=settings.frontend_dir, html=True), name="frontend")
    else:
        logger.warning("Không tìm thấy thư mục frontend: %s", settings.frontend_dir)

    return app


app = create_app()
