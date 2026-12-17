"""Cấu hình ứng dụng, đọc từ biến môi trường hoặc file .env."""
from __future__ import annotations

import logging
from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Thư mục gốc của repo: backend/app/config.py -> lên 2 cấp
ROOT_DIR: Path = Path(__file__).resolve().parents[2]
BACKEND_DIR: Path = ROOT_DIR / "backend"

DEV_SECRET = "dev-secret-doi-ngay-khi-deploy-0123456789"

logger = logging.getLogger("game.config")


class Settings(BaseSettings):
    """Toàn bộ cấu hình runtime. Mỗi trường có thể ghi đè bằng biến môi trường cùng tên."""

    model_config = SettingsConfigDict(
        env_file=(str(ROOT_DIR / ".env"), str(BACKEND_DIR / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Đảo Kẹo Bông"
    environment: str = Field(default="development", description="development | production | test")

    # SQLite khi dev; đặt DATABASE_URL=postgresql+psycopg://... để dùng PostgreSQL
    database_url: str = f"sqlite:///{(BACKEND_DIR / 'game.db').as_posix()}"

    # Tự chạy `alembic upgrade head` khi khởi động để chỉ cần một lệnh là chạy được
    auto_migrate: bool = True

    secret_key: str = DEV_SECRET
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60 * 24 * 7

    data_dir: Path = ROOT_DIR / "data"
    frontend_dir: Path = ROOT_DIR / "frontend"

    # Danh sách origin cho CORS, phân tách bằng dấu phẩy (để trống nếu chạy chung origin)
    cors_origins: str = ""

    # Có tin header X-Forwarded-For hay không (chỉ bật khi đứng sau reverse proxy tin cậy)
    trust_proxy_headers: bool = False

    # Tạo sẵn tài khoản quản trị lúc khởi động (nếu chưa có). Có rồi thì chỉ đảm bảo quyền admin, KHÔNG đổi mật khẩu.
    admin_username: str = ""
    admin_password: str = ""

    # Gửi email mã xác minh. Cổng 587/2525 dùng STARTTLS, 465 dùng SSL
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    mail_from: str = ""  # vd. "Dao Keo Bong <game@tenmien.com>"; trống thì dùng smtp_username
    # Bắt xác minh email khi đăng ký và đăng nhập trên máy lạ. Trống: bật khi production hoặc khi đã có SMTP_HOST
    email_verification: bool | None = None
    # Số ngày nhớ một thiết bị đã nhập đúng mã. 0: lần đăng nhập nào cũng hỏi mã
    trusted_device_days: int = Field(default=30, ge=0, le=365)

    # Bật/tắt trang tài liệu API (/docs). Mặc định tắt khi ENVIRONMENT=production.
    docs_enabled: bool | None = None

    @field_validator("database_url")
    @classmethod
    def _normalize_db_url(cls, v: str) -> str:
        """Render/Heroku cấp URL dạng postgres://… — đổi sang driver psycopg 3 mà SQLAlchemy dùng."""
        for prefix in ("postgres://", "postgresql://"):
            if v.startswith(prefix):
                return "postgresql+psycopg://" + v[len(prefix):]
        return v

    @property
    def show_docs(self) -> bool:
        return self.docs_enabled if self.docs_enabled is not None else self.environment != "production"

    @property
    def verify_email(self) -> bool:
        if self.email_verification is not None:
            return self.email_verification
        return self.environment == "production" or bool(self.smtp_host)

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")


@lru_cache
def get_settings() -> Settings:
    """Trả về cấu hình (được cache). Cảnh báo nếu dùng secret mặc định ngoài môi trường dev."""
    settings = Settings()
    if settings.secret_key == DEV_SECRET and settings.environment not in ("development", "test"):
        raise RuntimeError(f"SECRET_KEY chưa được đặt cho môi trường '{settings.environment}'!")
    if settings.environment == "production" and len(settings.secret_key) < 32:
        raise RuntimeError("SECRET_KEY cho production phải dài ít nhất 32 ký tự.")
    if settings.environment == "production" and settings.verify_email and not settings.smtp_host:
        raise RuntimeError("Chưa có SMTP_HOST để gửi mã xác minh. Điền SMTP_* (xem README) hoặc đặt EMAIL_VERIFICATION=false.")
    if settings.secret_key == DEV_SECRET and settings.environment == "development":
        logger.warning("Đang dùng SECRET_KEY mặc định cho dev. Hãy đặt SECRET_KEY trong .env.")
    return settings
