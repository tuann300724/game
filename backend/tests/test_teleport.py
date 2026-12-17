"""Nút dịch chuyển: điểm đến, giá, hồi chiêu, bấm trùng, gói vị trí cũ tới trễ, người khác thấy hiệu ứng."""
from __future__ import annotations

import asyncio
import json
import math
from threading import Barrier, Thread

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.models import Character, CurrencyTransaction, TravelTicket
from app.services import teleport_service
from app.services.game_data import get_game_data
from app.websocket.hub import hub
from tests.conftest import FakeClock, place
from tests.test_islands import _recv_until
from tests.test_jobs import OFFICE, Worker

API = "/api/v1"
DATA = get_game_data()
CFG = DATA.travel.teleport


class Hopper(Worker):
    def go(self, to: str, **extra):
        return self.call("POST", f"{API}/teleport", {"to": to, **extra})

    def places(self) -> dict:
        return self.call("GET", f"{API}/teleport").json()

    def me(self) -> dict:
        return self.call("GET", f"{API}/characters/me").json()["character"]


@pytest.fixture(autouse=True)
def no_reserved_spots() -> None:
    teleport_service._reserved.clear()


@pytest.fixture()
def hopper(client: TestClient) -> Hopper:
    return Hopper(client, "dichchuyen")


def reachable(map_id: str) -> set[tuple[int, int]]:
    world = DATA.maps[map_id]
    s = world.tile_size
    start = (int(world.center.x // s), int(world.center.y // s))
    seen, todo = {start}, [start]
    while todo:
        x, y = todo.pop()
        for n in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            ch = world.tile_char(*n)
            if n not in seen and ch is not None and world.tiles[ch].walkable:
                seen.add(n)
                todo.append(n)
    return seen


@pytest.mark.parametrize("map_id", ["home", "hub", "city"])
def test_center_reaches_every_door_dock_and_station(map_id: str) -> None:
    world = DATA.maps[map_id]
    seen = reachable(map_id)
    assert (int(world.center.x // 32), int(world.center.y // 32)) in seen and world.is_walkable(world.center.x, world.center.y)
    for b in world.buildings:
        assert (int(b["x"] + b["w"] / 2), b["y"] + b["h"]) in seen, b["name"]
    for d in world.docks:
        assert any((x, y) in seen for x in range(d.x - 1, d.x + d.w + 1) for y in range(d.y - 1, d.y + d.h + 1)), d.id
    if world.home_lot:
        x, y = world.home_door()
        assert (int(x // 32), int(y // 32)) in seen
    assert set(teleport_service.landing_tiles(map_id)) <= seen
    assert len(teleport_service.landing_tiles(map_id)) >= 8


def test_center_is_not_the_dock_or_station() -> None:
    for m in DATA.maps.values():
        assert math.dist((m.center.x, m.center.y), (m.arrival.x, m.arrival.y)) > 300, m.map_id
    zone = DATA.city.zone_at(DATA.city.center.x, DATA.city.center.y)
    assert zone["id"] == "city_plaza"
    assert CFG.prices["home"] == CFG.prices["hub"] == 0
    assert CFG.prices["city"] > max(line.price for line in DATA.travel.lines)


@pytest.mark.parametrize("start", ["home", "hub", "city"])
def test_go_everywhere_from_every_map(hopper: Hopper, clock: FakeClock, start: str) -> None:
    for to in ("home", "hub", "city"):
        m = DATA.maps[start]
        place(hopper.client, hopper.id, start, m.arrival.x, m.arrival.y)
        hopper.coins(100)
        clock.advance(CFG.cooldown_seconds)
        teleport_service._reserved.clear()
        res = hopper.go(to).json()
        c = res["character"]
        center = DATA.maps[to].center
        assert (c["map_id"], c["x"], c["y"]) == (to, center.x, center.y)
        assert c["coins"] == 100 - (CFG.prices[to] if to != start else 0)
        # Đi bộ ngay được từ chỗ vừa tới, và tải lại trang vẫn đúng chỗ
        clock.advance(1)
        moved = hopper.call("PUT", f"{API}/characters/me/position",
                            {"x": c["x"] + 60, "y": c["y"], "teleport_ready_at": c["teleport_ready_at"]}).json()
        assert moved["accepted"], moved
        assert (hopper.me()["map_id"], hopper.me()["x"]) == (to, c["x"] + 60)


def test_client_cannot_choose_the_spot(hopper: Hopper) -> None:
    assert hopper.go("hub", x=10, y=10).status_code == 422
    assert hopper.go("moon").json()["error_code"] == "UNKNOWN_MAP"


def test_not_enough_coins_but_home_is_always_free(hopper: Hopper, clock: FakeClock) -> None:
    hopper.coins(28)
    res = hopper.go("city")
    assert res.status_code == 409 and res.json()["error_code"] == "NOT_ENOUGH_COINS" and "12 xu" in res.json()["message"]
    assert (hopper.me()["map_id"], hopper.coins()) == ("hub", 28)
    # Bị từ chối thì không tính hồi chiêu; hết sạch xu ở thành phố vẫn về được
    hopper.coins(0)
    place(hopper.client, hopper.id, "city", 800, 320)
    assert hopper.go("home").json()["map_id"] == "home" and hopper.coins() == 0


def test_cooldown_lives_in_the_database(hopper: Hopper, clock: FakeClock) -> None:
    hopper.coins(100)
    first = hopper.go("hub").json()
    assert first["price"] == 0  # đang ở Sảnh: về trung tâm miễn phí
    clock.advance(CFG.cooldown_seconds - 5)
    blocked = hopper.go("city")
    assert blocked.status_code == 429 and blocked.json()["error_code"] == "TELEPORT_COOLDOWN"
    assert blocked.json()["details"]["retry_after"] == 5
    assert hopper.me()["teleport_ready_at"] == first["character"]["teleport_ready_at"] == hopper.places()["ready_at"]
    clock.advance(5)
    assert hopper.go("city").json()["character"]["coins"] == 100 - CFG.prices["city"]


def test_double_click_charges_once(hopper: Hopper) -> None:
    hopper.coins(200)
    gate, out = Barrier(4), []

    def press() -> None:
        gate.wait()
        out.append(hopper.go("city").status_code)

    threads = [Thread(target=press) for _ in range(4)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(out) == [200, 429, 429, 429]
    assert hopper.coins() == 200 - CFG.prices["city"]
    with hopper.client.session_factory() as db:
        log = db.scalars(select(CurrencyTransaction).where(CurrencyTransaction.reason == "teleport")).all()
        assert [(t.delta, t.ref) for t in log] == [(-CFG.prices["city"], "hub>city")]


def test_failure_changes_nothing(hopper: Hopper, monkeypatch: pytest.MonkeyPatch) -> None:
    hopper.coins(100)
    before = hopper.me()

    def broken(*_):
        raise RuntimeError("hỏng giữa chừng")

    monkeypatch.setattr(teleport_service, "_pick_spot", broken)
    with pytest.raises(RuntimeError):
        hopper.go("city")
    after = hopper.me()
    assert {k: after[k] for k in ("map_id", "x", "y", "coins", "teleport_ready_at")} \
        == {k: before[k] for k in ("map_id", "x", "y", "coins", "teleport_ready_at")}


def test_people_arriving_together_do_not_overlap(client: TestClient) -> None:
    crowd = [Hopper(client, f"khach{i}") for i in range(6)]
    spots = []
    for h in crowd:
        c = h.go("hub").json()["character"]
        spots.append((c["x"], c["y"]))
        center = DATA.world.center
        assert math.dist((c["x"], c["y"]), (center.x, center.y)) <= CFG.spread_tiles * 32
    assert len(set(spots)) == len(spots)


def test_delivery_blocks_until_cancelled(hopper: Hopper) -> None:
    hopper.stand("city", OFFICE)
    shift = hopper.start().json()["shift"]
    assert hopper.places()["delivery"]["id"] == shift["id"]
    assert hopper.go("home").json()["error_code"] == "JOB_ACTIVE"
    other = Hopper(hopper.client, "nguoikhac")
    assert other.call("POST", f"{API}/jobs/shifts/{shift['id']}/cancel").json()["error_code"] == "SHIFT_CLOSED"
    assert hopper.call("POST", f"{API}/jobs/shifts/{shift['id']}/cancel").json()["ok"]
    assert hopper.call("POST", f"{API}/jobs/shifts/{shift['id']}/cancel").json()["error_code"] == "SHIFT_CLOSED"
    # Hủy thì mất lượt, không có lương
    board = hopper.board()
    assert board["active"] is None and board["jobs"]["delivery"]["turns_left"] == 4 and hopper.paid() == []
    assert hopper.go("home").json()["map_id"] == "home"


def test_late_delivery_does_not_block(hopper: Hopper, clock: FakeClock) -> None:
    hopper.stand("city", OFFICE)
    hopper.start()
    clock.advance(600)
    assert hopper.places()["delivery"] is None and hopper.go("home").json()["ok"]


def test_ticket_is_kept(hopper: Hopper) -> None:
    hopper.stand("hub", "Trạm Xe Làng")
    hopper.coins(100)
    tid = hopper.ticket().json()["ticket"]["id"]
    assert hopper.go("home").json()["ok"]
    with hopper.client.session_factory() as db:
        assert db.get(TravelTicket, tid).used_at is None


def test_late_saved_position_is_ignored(hopper: Hopper, clock: FakeClock) -> None:
    clock.advance(5)
    x, y = DATA.world.center.x, DATA.world.center.y
    c = hopper.go("hub").json()["character"]
    clock.advance(2)
    late = hopper.call("PUT", f"{API}/characters/me/position", {"x": x + 40, "y": y, "teleport_ready_at": None})
    assert late.json()["error_code"] == "STALE_POSITION"
    assert (hopper.me()["x"], hopper.me()["y"]) == (c["x"], c["y"])


def test_realtime(client: TestClient, clock: FakeClock) -> None:
    """Người ở lại thấy hiệu ứng biến mất, người ở nơi đến thấy hiện ra; gói vị trí cũ tới trễ bị bỏ."""
    a, b, c = (Hopper(client, n) for n in ("nguoidi", "nguoiolai", "nguoidon"))
    place(client, a.id, "hub", 1040, 688)
    place(client, b.id, "hub", 1072, 688)
    place(client, c.id, "city", DATA.city.center.x, DATA.city.center.y)
    a.coins(100)
    old, hub.session_factory = hub.session_factory, client.session_factory
    try:
        with client.websocket_connect("/ws") as wa, client.websocket_connect("/ws") as wb, client.websocket_connect("/ws") as wc:
            for ws, who in ((wa, a), (wb, b), (wc, c)):
                ws.send_text(json.dumps({"type": "auth", "token": who.token}))
                assert _recv_until(ws, "welcome")["warp"] == 0
            asyncio.run(hub.tick())
            assert a.id in hub.peers[b.id].visible
            assert {p["to"]: p["online"] for p in a.places()["places"]} == {"home": None, "hub": 2, "city": 1, "harbor": 0, "marsh": 0}

            res = a.go("city").json()["character"]
            # Điểm trung tâm đã có người đứng nên phải lệch ra
            assert (res["x"], res["y"]) != (DATA.city.center.x, DATA.city.center.y)
            assert _recv_until(wa, "room")["warp"] == 1
            assert _recv_until(wb, "warp")["id"] == a.id
            while True:
                seen = {p["id"]: p for p in _recv_until(wc, "snapshot")["players"]}
                if a.id in seen:
                    break
            assert seen[a.id]["n"] is True and (seen[a.id]["x"], seen[a.id]["y"]) == (res["x"], res["y"])

            # Snapshot gửi lúc client còn đổi cảnh coi như mất: cảnh mới báo fresh thì nhận lại đủ người, dù họ đứng yên
            assert hub.peers[a.id].visible == {c.id}
            asyncio.run(hub.on_scene(hub.peers[a.id], {"type": "scene", "scene": "island", "fresh": True}))
            assert hub.peers[a.id].visible == set()

            # Gói cũ (w=0) rơi đúng vào gần chỗ mới vẫn không được nhận; gói mới thì được
            peer = hub.peers[a.id]
            asyncio.run(hub.on_move(peer, {"type": "move", "w": 0, "x": res["x"] + 10, "y": res["y"]}))
            assert (peer.x, peer.y) == (res["x"], res["y"]) and not peer.violations
            asyncio.run(hub.on_move(peer, {"type": "move", "w": 1, "x": res["x"] + 10, "y": res["y"]}))
            assert peer.x == res["x"] + 10
    finally:
        hub.session_factory = old
    with client.session_factory() as db:
        assert db.get(Character, a.id).map_id == "city"
