"""Lỗi nghiệp vụ có mã lỗi và thông điệp tiếng Việt, trả về client theo định dạng thống nhất."""
from __future__ import annotations

from typing import Any


class GameError(Exception):
    """Lỗi nghiệp vụ: client nhận `{ok: false, error_code, message, details}`."""

    def __init__(
        self,
        error_code: str,
        message: str,
        status_code: int = 400,
        details: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.error_code = error_code
        self.message = message
        self.status_code = status_code
        self.details = details or {}
        self.headers = headers

    def to_payload(self) -> dict[str, Any]:
        return {
            "ok": False,
            "error_code": self.error_code,
            "message": self.message,
            "details": self.details,
        }
