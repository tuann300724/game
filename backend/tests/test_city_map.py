"""Bản đồ Thành phố Mây Xanh mở rộng: mọi nơi đi tới được, không kẹt, cửa hàng cũ giữ nguyên chỗ."""
from __future__ import annotations

import math

from fastapi.testclient import TestClient

from app.services.game_data import get_game_data
from tests.conftest import FakeClock, place
from tests.test_city import API, Traveler

CITY = get_game_data().city
OLD_SHOPS = {"Lumi Basic": (3, 6), "Nova Street": (11, 6), "Ga Mây Xanh": (21, 5), "Hana Mode": (34, 6), "Atlas Outdoor": (42, 6),
             "Kéo Vàng Salon": (5, 18), "Nhà Thuốc Mây Xanh": (12, 18)}


def open_tile(x: int, y: int) -> bool:
    ch = CITY.tile_char(x, y)
    return ch is not None and CITY.tiles[ch].walkable


def reachable() -> set[tuple[int, int]]:
    start = (int(CITY.spawn.x // CITY.tile_size), int(CITY.spawn.y // CITY.tile_size))
    seen, todo = {start}, [start]
    while todo:
        x, y = todo.pop()
        for n in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if n not in seen and open_tile(*n):
                seen.add(n)
                todo.append(n)
    return seen


def door_tile(b: dict) -> tuple[int, int]:
    return int(b["x"] + b["w"] / 2), b["y"] + b["h"]


def test_everywhere_is_reachable_from_spawn() -> None:
    seen = reachable()
    walkable = {(x, y) for y in range(CITY.height) for x in range(CITY.width) if open_tile(x, y)}
    assert walkable == seen  # không có ô nào đứng được mà bị nhốt
    raw = get_game_data().raw["city"]
    for b in [*CITY.buildings, *raw["stalls"]]:
        assert door_tile(b) in seen, b["name"]
    for p in raw["props"]:
        assert (p["x"], p["y"]) in seen, p
    # Mỗi khu phố đều có chỗ đứng
    for z in CITY.zones:
        assert any(CITY.zone_at((x + 0.5) * 32, (y + 0.5) * 32) is z for x, y in seen), z["name"]


def test_old_shops_and_old_ground_unchanged() -> None:
    assert (CITY.width, CITY.height) == (80, 60)
    places = {b["name"]: (b["x"], b["y"]) for b in CITY.buildings}
    assert {k: places[k] for k in OLD_SHOPS} == OLD_SHOPS
    assert (CITY.arrival.x, CITY.arrival.y) == (800, 320)


def test_towers() -> None:
    towers = CITY.towers
    assert 12 <= len(towers) <= 15 and all(5 <= t["floors"] <= 15 for t in towers)
    assert len({t["style"] for t in towers}) >= 5 and len({t["name"] for t in towers}) == len(towers)
    # Hai tòa cạnh nhau (tòa gần nhất về phía đông, cùng dãy) không cùng kiểu
    for t in towers:
        east = [o for o in towers if o["y"] == t["y"] and o["x"] > t["x"]]
        if east:
            assert min(east, key=lambda o: o["x"])["style"] != t["style"], t["name"]


def test_old_player_on_blocked_tile_stays_in_city(client: TestClient) -> None:
    t = Traveler(client, "nguoicu")
    bx, by = CITY.building_door("Tháp Mây")
    place(client, t.id, "city", bx, by - 40)  # đứng trong thân tòa nhà mới xây
    ch = t.call("GET", f"{API}/characters/me").json()["character"]
    assert (ch["map_id"], ch["x"], ch["y"]) == ("city", CITY.arrival.x, CITY.arrival.y)


def test_walk_to_new_districts(client: TestClient, clock: FakeClock) -> None:
    """Server chấp nhận bước chân trên cầu, vạch qua đường và phố mới."""
    t = Traveler(client, "dibo")
    for x, y in ((38, 53), (50, 14), (10, 40), (62, 24), (37, 57), (10, 52)):
        px, py = CITY.tile_center(x, y)
        place(client, t.id, "city", px, py)
        clock.advance(2)
        res = t.call("PUT", f"{API}/characters/me/position", {"x": px + 10, "y": py}).json()
        assert res["accepted"] is True, (x, y, res)
        assert math.isclose(res["x"], px + 10)
