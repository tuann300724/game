"""Test các bản vá bảo mật: thu hồi phiên, chống dò mật khẩu, IP sau proxy, ETag /game-data."""
from __future__ import annotations

import json
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.routers import deps
from app.services.game_data import get_game_data
from app.websocket.hub import hub
from tests.conftest import FakeClock


def register(client: TestClient, name: str, password: str = "matkhau123") -> str:
    res = client.post("/api/v1/auth/register", json={"username": name, "password": password})
    assert res.status_code == 201, res.text
    return res.json()["access_token"]


def test_logout_revokes_every_session(client: TestClient) -> None:
    token = register(client, "dang_xuat")
    cfg = get_game_data().character
    h = {"Authorization": f"Bearer {token}"}
    client.post("/api/v1/characters", headers=h,
                json={"name": "Dang Xuat", "hair_color": cfg.hair_colors[0].hex, "shirt_color": cfg.shirt_colors[0].hex})
    # Phiên thứ hai (thiết bị khác)
    other = client.post("/api/v1/auth/login", json={"username": "dang_xuat", "password": "matkhau123"}).json()["access_token"]
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {other}"}).status_code == 200

    assert client.post("/api/v1/auth/logout", headers=h).status_code == 200
    for t in (token, other):  # mọi token cũ đều bị từ chối
        res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {t}"})
        assert res.status_code == 401 and res.json()["error_code"] == "TOKEN_REVOKED"

    old_factory = hub.session_factory
    hub.session_factory = client.session_factory
    try:
        with client.websocket_connect("/ws") as ws:  # WebSocket cũng không nhận token đã thu hồi
            ws.send_text(json.dumps({"type": "auth", "token": token}))
            assert ws.receive_json()["code"] == 4001
    finally:
        hub.session_factory = old_factory

    fresh = client.post("/api/v1/auth/login", json={"username": "dang_xuat", "password": "matkhau123"}).json()["access_token"]
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {fresh}"}).status_code == 200


def test_login_lockout_per_account(client: TestClient, clock: FakeClock) -> None:
    register(client, "bi_do_mk")
    rules = get_game_data().actions.login_protection
    for _ in range(rules.max_failures):
        clock.advance(10)  # mỗi lần cách nhau để không dính rate limit theo IP
        bad = client.post("/api/v1/auth/login", json={"username": "bi_do_mk", "password": "sai-mat-khau"})
        assert bad.json()["error_code"] == "INVALID_CREDENTIALS"
    clock.advance(10)
    locked = client.post("/api/v1/auth/login", json={"username": "bi_do_mk", "password": "matkhau123"})
    assert locked.status_code == 429 and locked.json()["error_code"] == "LOGIN_LOCKED"  # đúng mật khẩu cũng bị chặn
    clock.advance(rules.lock_seconds + 1)
    assert client.post("/api/v1/auth/login", json={"username": "bi_do_mk", "password": "matkhau123"}).status_code == 200


def test_password_policy(client: TestClient) -> None:
    res = client.post("/api/v1/auth/register", json={"username": "mk_ngan", "password": "1234567"})
    assert res.status_code == 422  # tài khoản mới cần ≥ 8 ký tự


def test_game_data_etag(client: TestClient) -> None:
    first = client.get("/api/v1/game-data")
    etag = first.headers["etag"]
    again = client.get("/api/v1/game-data", headers={"If-None-Match": etag})
    assert again.status_code == 304 and not again.content
    changed = client.get("/api/v1/game-data", headers={"If-None-Match": '"phien-ban-cu"'})
    assert changed.status_code == 200


@pytest.mark.parametrize(("trust", "expected"), [(True, "203.0.113.9"), (False, "testclient")])
def test_client_ip_uses_rightmost_forwarded(monkeypatch: pytest.MonkeyPatch, trust: bool, expected: str) -> None:
    monkeypatch.setattr(deps, "get_settings", lambda: SimpleNamespace(trust_proxy_headers=trust))
    # Phần tử đầu do client tự khai (giả mạo); phần tử cuối do reverse proxy tin cậy thêm vào
    req = SimpleNamespace(headers={"x-forwarded-for": "1.2.3.4, 203.0.113.9"}, client=SimpleNamespace(host="testclient"))
    assert deps.client_ip(req) == expected
