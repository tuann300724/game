"""Endpoint WebSocket /ws: xác thực JWT ở gói tin đầu tiên, rồi chuyển gói tin cho hub."""
from __future__ import annotations

import asyncio
import json
import time
from collections import deque
from urllib.parse import urlparse

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.config import get_settings
from app.services.errors import GameError
from app.services.game_data import get_game_data
from app.services.security import decode_token_claims
from app.websocket.hub import Peer, hub, load_peer_state

router = APIRouter()


def _origin_allowed(ws: WebSocket) -> bool:
    """Chặn trang web lạ mở WebSocket tới server (Origin phải trùng host hoặc nằm trong CORS_ORIGINS)."""
    origin = ws.headers.get("origin")
    if not origin:
        return True  # client không phải trình duyệt (test, công cụ) — vẫn phải có JWT hợp lệ
    allowed = get_settings().cors_origin_list
    if origin in allowed:
        return True
    return urlparse(origin).netloc == ws.headers.get("host")


def _client_ip(ws: WebSocket) -> str:
    """Cùng quy tắc với REST: chỉ tin phần tử cuối của X-Forwarded-For khi đã bật TRUST_PROXY_HEADERS."""
    if get_settings().trust_proxy_headers:
        forwarded = ws.headers.get("x-forwarded-for")
        if forwarded:
            return forwarded.split(",")[-1].strip()
    return ws.client.host if ws.client else "unknown"


@router.websocket("/ws")
async def websocket_endpoint(ws: WebSocket) -> None:
    cfg = get_game_data().realtime.websocket
    if not _origin_allowed(ws):
        await ws.close(code=1008, reason="Origin không hợp lệ")
        return
    # Giới hạn số kết nối đồng thời từ một IP (chống mở hàng loạt socket)
    ip = _client_ip(ws)
    if hub.connections_from(ip) >= cfg.max_connections_per_ip:
        await ws.close(code=1008, reason="Quá nhiều kết nối")
        return
    await ws.accept()

    # 1) Xác thực: gói đầu tiên {"type": "auth", "token": "..."} trong thời hạn cho phép
    try:
        raw = await asyncio.wait_for(ws.receive_text(), timeout=cfg.auth_timeout_seconds)
        msg = json.loads(raw)
        if not isinstance(msg, dict) or msg.get("type") != "auth":
            raise GameError("AUTH_REQUIRED", "Cần xác thực trước.", 401)
        user_id, version = decode_token_claims(str(msg.get("token", "")))
        state = await asyncio.to_thread(_load, user_id, version)
        if state is None:
            raise GameError("NO_CHARACTER", "Tài khoản chưa có nhân vật hoặc đã bị khóa.", 401)
    except (asyncio.TimeoutError, json.JSONDecodeError, WebSocketDisconnect, GameError) as err:
        message = err.message if isinstance(err, GameError) else "Xác thực thất bại."
        try:
            await ws.send_text(json.dumps({"type": "error", "code": 4001, "message": message}, ensure_ascii=False))
            await ws.close(code=4001, reason="auth")
        except Exception:
            pass
        return

    now = time.monotonic()
    peer = Peer(
        ws=ws, user_id=user_id, ip=ip, character_id=state["character_id"], name=state["name"], hair=state["hair"], shirt=state["shirt"],
        gender=state["gender"], body_type=state["body_type"], hair_style=state["hair_style"], outfit=state["outfit"], look=state["look"],
        level=state["level"], x=state["x"], y=state["y"], last_move=now - state["age"],
        last_move_wall=state["last_move_wall"], map_id=state["map_id"], chat_tokens=float(get_game_data().realtime.chat.rate_capacity),
        chat_updated=now, held=state["held"], held_until=state["held_until"], boat=state["boat"],
    )
    await hub.join(peer)

    # 2) Vòng nhận gói tin: giới hạn kích thước và tần suất mỗi kết nối
    window: deque[float] = deque()
    try:
        while True:
            raw = await ws.receive_text()
            if len(raw.encode("utf-8")) > cfg.max_message_bytes:
                await hub.close(peer, 1009, "Gói tin quá lớn.")
                break
            t = time.monotonic()
            window.append(t)
            while window and t - window[0] > 1:
                window.popleft()
            if len(window) > cfg.max_messages_per_second:
                await hub.close(peer, 1008, "Gửi quá nhiều gói tin.")
                break
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                continue
            if isinstance(msg, dict):
                await hub.handle(peer, msg)
    except WebSocketDisconnect:
        pass
    except RuntimeError:
        # Socket đã bị đóng phía server (bị kick/timeout)
        pass
    finally:
        await hub.leave(peer)


def _load(user_id: int, version: int) -> dict | None:
    with hub.session_factory() as db:
        return load_peer_state(db, user_id, version)
