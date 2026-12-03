"""Router số liệu tĩnh và kiểm tra sức khỏe server."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request, Response

from app.services.game_data import get_game_data

router = APIRouter(tags=["Hệ thống"])


@router.get("/health")
def health() -> dict[str, Any]:
    return {"ok": True, "data_version": get_game_data().version}


@router.get("/game-data", response_model=None)
def game_data(request: Request, response: Response) -> dict[str, Any] | Response:
    """Số liệu tĩnh của game. Có ETag theo phiên bản data/ → trình duyệt hỏi lại và nhận 304 nếu không đổi."""
    data = get_game_data()
    etag = f'"{data.version}"'
    headers = {"ETag": etag, "Cache-Control": "no-cache"}
    if etag in [t.strip() for t in request.headers.get("if-none-match", "").split(",")]:
        return Response(status_code=304, headers=headers)
    response.headers.update(headers)
    return data.public_payload()
