"""Test đảo riêng & Sảnh chính: đi thuyền, ngắm đảo (chỉ xem), realtime tách không gian."""
from __future__ import annotations

import json

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.models import Character, FarmPlot
from app.services.game_data import get_game_data
from app.websocket.hub import hub
from tests.conftest import FakeClock, place

API = "/api/v1"


def make_player(client: TestClient, name: str) -> tuple[dict[str, str], int, str]:
    res = client.post(f"{API}/auth/register", json={"username": name, "password": "matkhau123"})
    token = res.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    cfg = get_game_data().character
    res = client.post(f"{API}/characters", headers=headers,
                      json={"name": name.replace("_", " "), "hair_color": cfg.hair_colors[0].hex,
                            "shirt_color": cfg.shirt_colors[0].hex})
    assert res.status_code == 201, res.text
    return headers, res.json()["character"]["id"], token


def dock_point(map_id: str) -> dict[str, float]:
    """Một điểm đi được nằm ngay trên bến thuyền của bản đồ."""
    world = get_game_data().map(map_id)
    d, s = world.docks[0], world.tile_size
    for ty in range(d.y, d.y + d.h):
        for tx in range(d.x, d.x + d.w):
            x, y = tx * s + s / 2, ty * s + s / 2
            if world.is_walkable(x, y):
                return {"x": x, "y": y}
    raise AssertionError("bến không có ô đi được")


def test_travel_between_home_and_hub(client: TestClient, clock: FakeClock) -> None:
    data = get_game_data()
    h, cid, _ = make_player(client, "thuy_thu")
    me = client.get(f"{API}/characters/me", headers=h).json()["character"]
    assert me["map_id"] == "home"

    # Đứng trước cửa nhà (xa bến) → không đi được
    clock.advance(1)
    far = client.post(f"{API}/travel", headers=h, json={"x": me["x"], "y": me["y"], "to": "hub"})
    assert far.status_code == 409 and far.json()["error_code"] == "NOT_AT_DOCK"
    # Bản đồ lạ bị chặn ngay ở schema
    assert client.post(f"{API}/travel", headers=h, json={"x": me["x"], "y": me["y"], "to": "mars"}).status_code == 422

    # Ra bến → sang Sảnh, đặt chân đúng điểm đến
    place(client, cid, "home", **dock_point("home"))
    clock.advance(4)
    ok = client.post(f"{API}/travel", headers=h, json={**dock_point("home"), "to": "hub"})
    assert ok.status_code == 200, ok.text
    c = ok.json()["character"]
    assert (c["map_id"], c["x"], c["y"]) == ("hub", data.world.arrival.x, data.world.arrival.y)

    # Đang ở Sảnh: đi tiếp "ra Sảnh" vô nghĩa; về nhà phải đứng ở bến Sảnh
    clock.advance(4)
    again = client.post(f"{API}/travel", headers=h, json={"x": c["x"], "y": c["y"], "to": "hub"})
    assert again.json()["error_code"] == "ALREADY_THERE"
    clock.advance(4)
    home = client.post(f"{API}/travel", headers=h, json={**dock_point("hub"), "to": "home"})
    assert home.status_code == 200, home.text
    assert home.json()["character"]["map_id"] == "home"

    # Không lợi dụng đi thuyền để "dịch chuyển" tọa độ: vị trí gửi kèm vẫn bị luật di chuyển kiểm tra
    clock.advance(4)
    cheat = client.post(f"{API}/travel", headers=h, json={**dock_point("home"), "to": "hub"})
    assert cheat.status_code == 200  # đứng đúng điểm đến (nằm trên bến) → hợp lệ
    clock.advance(4)
    jump = client.post(f"{API}/travel", headers=h, json={"x": 1040, "y": 688, "to": "home"})
    assert jump.json()["error_code"] in ("POSITION_REJECTED", "NOT_AT_DOCK")


def test_view_island_read_only(client: TestClient, clock: FakeClock) -> None:
    a, a_id, _ = make_player(client, "chu_dao")
    b, b_id, _ = make_player(client, "khach_ngam")
    with client.session_factory() as s:
        s.add(FarmPlot(character_id=a_id, tile_x=25, tile_y=16, state="tilled"))
        s.commit()

    # Cả hai còn ở đảo riêng → không ngắm được
    r = client.get(f"{API}/islands/{a_id}", headers=b)
    assert r.status_code == 409 and r.json()["error_code"] == "NOT_IN_HUB"

    place(client, a_id, "hub", 1040, 688)
    place(client, b_id, "hub", 1040, 688 + 400)  # quảng trường → phía nam, xa 400px
    assert client.get(f"{API}/islands/{a_id}", headers=b).json()["error_code"] == "TOO_FAR"
    assert client.get(f"{API}/islands/{b_id}", headers=b).json()["error_code"] == "OWN_ISLAND"

    place(client, b_id, "hub", 1040 + 60, 688)
    view = client.get(f"{API}/islands/{a_id}", headers=b)
    assert view.status_code == 200, view.text
    body = view.json()
    assert body["owner"]["name"] == "chu dao"
    assert [(p["tile_x"], p["tile_y"], p["state"]) for p in body["plots"]] == [(25, 16, "tilled")]
    assert body["house"]["template_id"] == get_game_data().housing.rules.starting_template
    assert "placed" not in body["house"]  # không lộ nội thất bên trong
    # Nhiệm vụ "ngắm đảo" tính một lần mỗi đảo mỗi ngày
    assert client.get(f"{API}/islands/{a_id}", headers=b).json()["notifications"] == []

    # Chỉ xem: khách không thao tác được lên ruộng người khác (API ruộng luôn là ruộng của chính mình)
    with client.session_factory() as s:
        assert s.scalars(select(FarmPlot).where(FarmPlot.character_id == b_id)).all() == []


def _recv_until(ws, kind: str, limit: int = 30) -> dict:
    for _ in range(limit):
        msg = ws.receive_json()
        if msg.get("type") == kind:
            return msg
    raise AssertionError(f"Không nhận được gói {kind}")


def test_realtime_spaces(client: TestClient, clock: FakeClock) -> None:
    """Ở Sảnh thì thấy nhau; ở đảo riêng thì không ai thấy, cũng không chat được."""
    _, a_id, ta = make_player(client, "o_sanh")
    _, b_id, tb = make_player(client, "o_nha")
    place(client, a_id, "hub", 1040, 688)
    place(client, b_id, "home", *get_game_data().home.spawn.model_dump().values())
    old = hub.session_factory
    hub.session_factory = client.session_factory
    try:
        with client.websocket_connect("/ws") as wa, client.websocket_connect("/ws") as wb:
            wa.send_text(json.dumps({"type": "auth", "token": ta}))
            wb.send_text(json.dumps({"type": "auth", "token": tb}))
            assert _recv_until(wa, "welcome")["room"].startswith("zone:")
            wel_b = _recv_until(wb, "welcome")
            assert wel_b["map_id"] == "home" and wel_b["room"] == f"home:{b_id}"

            # Người ở đảo riêng chat → bị từ chối nhẹ nhàng
            wb.send_text(json.dumps({"type": "chat", "text": "alo"}))
            assert "Sảnh" in _recv_until(wb, "chat_error")["message"]

            # Hai người đứng cùng tọa độ nhưng khác bản đồ → không ai thấy ai
            assert hub.peers[a_id].space == "hub" and hub.peers[b_id].space == f"home:{b_id}"
            hub.peers[b_id].x, hub.peers[b_id].y = hub.peers[a_id].x, hub.peers[a_id].y
            import asyncio

            asyncio.run(hub.tick())
            assert b_id not in hub.peers[a_id].visible and a_id not in hub.peers[b_id].visible

            # Đi thuyền ra Sảnh (REST) → hub cập nhật ngay, hai người thấy nhau
            arrival = get_game_data().world.arrival
            hub.teleport(b_id, "hub", 1040 + 30, 688, clock.now)
            assert hub.peers[b_id].space == "hub" and hub.peers[b_id].db_dirty is False
            asyncio.run(hub.tick())
            assert b_id in hub.peers[a_id].visible
            assert arrival.x > 0
    finally:
        hub.session_factory = old
    with client.session_factory() as s:
        assert s.get(Character, b_id).map_id == "home"  # teleport trong test không ghi DB
