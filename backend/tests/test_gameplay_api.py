"""Test luồng API giai đoạn 3: câu cá, làm nông, cửa hàng — kiểm tra server mới là nguồn sự thật."""
from __future__ import annotations

import random
import uuid

import pytest
from fastapi.testclient import TestClient

from app.services import farming_service, fishing_service
from app.services.fishing_sim import TICK_HZ, MinigameParams, Sim
from app.services.game_data import get_game_data
from tests.conftest import FakeClock, place

T = 32
LAKE_SHORE = {"x": 47 * T + 16, "y": 15 * T + 16}   # Sảnh: trên cầu giữa hồ
FARM_PATH = {"x": 25 * T + 16, "y": 17 * T + 16}    # đảo riêng: lối đi giữa hai luống
FARM_TILE = {"tile_x": 25, "tile_y": 16}
GENERAL_SHOP = {"x": 1040, "y": 670}                # trước cửa Tạp Hóa Làng
FISH_SHOP = {"x": 1168, "y": 670}                   # trước cửa Tiệm Cá


def cast_at(pos: dict[str, float], **kw) -> dict:
    """Thân yêu cầu quăng cần: mặc định nhìn sang trái, lực vừa, mồi giun."""
    return {**pos, "facing": "left", "power": 0.5, "bait": "worm", "request_id": str(uuid.uuid4()), **kw}


def play_well(minigame: dict) -> tuple[list[int], int]:
    """Người chơi giỏi giả lập: giữ khi cá ở trên tâm vùng xanh (có dự đoán theo vận tốc). Trả về (toggles, số tick)."""
    params = MinigameParams(**{k: minigame[k] for k in MinigameParams.__dataclass_fields__})
    sim = Sim(minigame["seed"], params)
    toggles: list[int] = []
    holding = False
    while sim.result is None:
        want = sim.fish_pos > sim.zone_pos + params.zone_size / 2 + sim.zone_vel * 0.25
        if want != holding:
            toggles.append(sim.tick)
            holding = want
        sim.step(holding)
    return toggles, sim.tick


@pytest.fixture()
def player(client: TestClient) -> dict[str, str]:
    res = client.post("/api/v1/auth/register", json={"username": "ngu_dan", "password": "matkhau123"})
    headers = {"Authorization": f"Bearer {res.json()['access_token']}"}
    cfg = get_game_data().character
    res = client.post("/api/v1/characters", headers=headers,
                      json={"name": "Ngư Dân", "hair_color": cfg.hair_colors[0].hex, "shirt_color": cfg.shirt_colors[0].hex})
    assert res.status_code == 201, res.text
    headers["X-Test-Cid"] = str(res.json()["character"]["id"])
    return headers


def test_fishing_flow(client: TestClient, clock: FakeClock, player: dict[str, str],
                      monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(fishing_service, "rng", random.Random(7))
    place(client, int(player["X-Test-Cid"]), "hub", 1040, 688)  # câu ở hồ của Sảnh, bán ở tiệm Sảnh

    # Đứng giữa quảng trường thì không câu được
    clock.advance(1)
    far = client.post("/api/v1/fishing/cast", headers=player, json=cast_at({"x": 1040, "y": 688}))
    assert far.status_code == 200 and far.json()["landed"] is False

    # Đi tới mép hồ rồi quăng cần
    clock.advance(4)
    cast = client.post("/api/v1/fishing/cast", headers=player, json=cast_at(LAKE_SHORE))
    assert cast.status_code == 200, cast.text
    body = cast.json()
    assert body["location"] == "lake" and "fish" not in body  # server không lộ loài cá

    # Giật cần trước khi cá cắn -> trượt
    early = client.post("/api/v1/fishing/reel", headers=player, json={"session_id": body["session_id"], "toggles": []})
    assert early.json()["caught"] is False
    # Phiên đã đóng thì không dùng lại được
    again = client.post("/api/v1/fishing/reel", headers=player, json={"session_id": body["session_id"], "toggles": []})
    assert again.status_code == 409

    # Chỉ khai "thắng" như kiểu cũ (không có nhịp bấm) → server tự chạy lại ván và thấy thua
    clock.advance(2)
    body = client.post("/api/v1/fishing/cast", headers=player, json=cast_at(LAKE_SHORE)).json()
    assert {"seed", "tick_hz", "limit_ticks"} <= set(body["minigame"])
    clock.advance(body["bite_in_seconds"] + 25 - 3)
    liar = client.post("/api/v1/fishing/reel", headers=player,
                       json={"session_id": body["session_id"], "success": True, "toggles": []})
    assert liar.json()["caught"] is False

    # Nhịp bấm thắng nhưng gửi về nhanh hơn thời gian chơi thật → bị từ chối
    clock.advance(2)
    body = client.post("/api/v1/fishing/cast", headers=player, json=cast_at(LAKE_SHORE)).json()
    toggles, ticks = play_well(body["minigame"])
    # Gửi trước thời điểm mà ván chơi này có thể kết thúc theo thời gian thực (trừ hao 0,4 giây)
    clock.advance(body["bite_in_seconds"] + ticks / TICK_HZ * 0.85 - 0.3 - 0.4)
    rushed = client.post("/api/v1/fishing/reel", headers=player, json={"session_id": body["session_id"], "toggles": toggles})
    assert rushed.json()["caught"] is False

    # Nhịp bấm không hợp lệ (không tăng dần) → bị từ chối
    clock.advance(2)
    body = client.post("/api/v1/fishing/cast", headers=player, json=cast_at(LAKE_SHORE)).json()
    clock.advance(body["bite_in_seconds"] + 5)
    bad = client.post("/api/v1/fishing/reel", headers=player, json={"session_id": body["session_id"], "toggles": [30, 10, 20]})
    assert bad.json()["caught"] is False

    # Chơi thật, đủ thời gian → server chạy lại ván, thấy thắng, mới chọn loài cá
    clock.advance(2)
    body = client.post("/api/v1/fishing/cast", headers=player, json=cast_at(LAKE_SHORE)).json()
    toggles, ticks = play_well(body["minigame"])
    clock.advance(body["bite_in_seconds"] + ticks / TICK_HZ + 0.2)
    res = client.post("/api/v1/fishing/reel", headers=player, json={"session_id": body["session_id"], "toggles": toggles})
    data = res.json()
    assert data["caught"] is True, data
    fish = get_game_data().fish.fish_by_id()[data["fish"]["id"]]
    assert "lake" in fish.locations
    assert data["first_time"] is True
    assert data["character"]["skills"]["fishing"]["exp"] == fish.exp

    inv = client.get("/api/v1/inventory", headers=player).json()["items"]
    assert any(i["item_code"] == f"fish_{fish.id}" and i["quantity"] == 1 for i in inv)
    book = client.get("/api/v1/fishing/collection", headers=player).json()
    assert book["caught"] == 1
    assert next(f for f in book["fish"] if f["id"] == fish.id)["count"] == 1

    # Quá hạn kéo -> cá bơi mất
    clock.advance(2)
    body = client.post("/api/v1/fishing/cast", headers=player, json=cast_at(LAKE_SHORE)).json()
    clock.advance(body["bite_in_seconds"] + 60)
    late = client.post("/api/v1/fishing/reel", headers=player, json={"session_id": body["session_id"], "toggles": []})
    assert late.json()["caught"] is False and late.json()["reason"] == "expired"

    # Bán cá ở Tạp Hóa Làng bị từ chối (tiệm không thu cá), ở Tiệm Cá thì được
    clock.advance(5)
    wrong = client.post("/api/v1/shop/sell", headers=player,
                        json={**GENERAL_SHOP, "shop_id": "general", "item_code": f"fish_{fish.id}", "quantity": 1})
    assert wrong.status_code == 409
    clock.advance(1)
    coins_before = client.get("/api/v1/characters/me", headers=player).json()["character"]["coins"]
    sold = client.post("/api/v1/shop/sell", headers=player,
                       json={**FISH_SHOP, "shop_id": "fish", "item_code": f"fish_{fish.id}", "quantity": 1})
    assert sold.status_code == 200, sold.text
    # Cá vừa câu còn tươi: giá theo cân nặng của đúng con này
    assert sold.json()["character"]["coins"] == coins_before + data["fish"]["price"]

    # Mua cần Gỗ Thông cần kỹ năng câu cá cấp 3
    clock.advance(1)
    up = client.post("/api/v1/fishing/rods/buy", headers=player, json={**FISH_SHOP, "level": 2})
    assert up.status_code == 409 and up.json()["error_code"] == "SKILL_TOO_LOW"


def test_farming_flow(client: TestClient, clock: FakeClock, player: dict[str, str],
                      monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(farming_service, "rng", random.Random(3))
    act = {**FARM_PATH, **FARM_TILE}

    # Ruộng chỉ có trên đảo riêng: đứng ở Sảnh thì không làm nông được
    place(client, int(player["X-Test-Cid"]), "hub", 1040, 688)
    clock.advance(1)
    wrong = client.post("/api/v1/farm/till", headers=player, json={"x": 1040, "y": 688, **FARM_TILE})
    assert wrong.status_code == 409 and wrong.json()["error_code"] == "WRONG_MAP"
    place(client, int(player["X-Test-Cid"]), "home", FARM_PATH["x"], FARM_PATH["y"])
    clock.advance(4)

    # Ô không phải đất ruộng
    bad = client.post("/api/v1/farm/till", headers=player, json={**FARM_PATH, "tile_x": 25, "tile_y": 17})
    assert bad.json()["error_code"] == "NOT_FARMLAND"

    clock.advance(1)
    r = client.post("/api/v1/farm/plant", headers=player, json={**act, "crop_id": "carrot"})
    assert r.json()["error_code"] == "NOT_TILLED"

    clock.advance(1)
    assert client.post("/api/v1/farm/till", headers=player, json=act).status_code == 200
    clock.advance(1)
    r = client.post("/api/v1/farm/plant", headers=player, json={**act, "crop_id": "carrot"})
    assert r.status_code == 200, r.text
    assert r.json()["inventory"] == [{"item_code": "seed_carrot", "quantity": 5}]  # quà khởi đầu 6 hạt

    # Không gieo được cây vượt cấp kỹ năng
    clock.advance(1)
    client.post("/api/v1/farm/till", headers=player, json={**FARM_PATH, "tile_x": 26, "tile_y": 16})
    clock.advance(1)
    r = client.post("/api/v1/farm/plant", headers=player,
                    json={**FARM_PATH, "tile_x": 26, "tile_y": 16, "crop_id": "pumpkin"})
    assert r.json()["error_code"] == "SKILL_TOO_LOW"

    clock.advance(1)
    assert client.post("/api/v1/farm/harvest", headers=player, json=act).json()["error_code"] == "NOT_READY"
    clock.advance(1)
    water = client.post("/api/v1/farm/water", headers=player, json=act)
    assert water.status_code == 200 and water.json()["plot"]["wet"] is True

    # Cà rốt lớn trong 20 phút khi đủ nước — kể cả khi người chơi offline
    clock.advance(21 * 60)
    plot = next(p for p in client.get("/api/v1/farm", headers=player).json()["plots"] if p["tile_x"] == 25)
    assert plot["ready"] is True and plot["stage"] == 3

    res = client.post("/api/v1/farm/harvest", headers=player, json=act)
    assert res.status_code == 200, res.text
    got = res.json()
    amount = got["harvested"]["amount"]
    assert 1 <= amount <= 2
    assert got["plot"]["state"] == "tilled"
    assert got["character"]["skills"]["farming"]["exp"] == 8

    # Bán cà rốt và mua hạt ở Tạp Hóa Làng (Sảnh chính); xu do server tính
    place(client, int(player["X-Test-Cid"]), "hub", GENERAL_SHOP["x"], GENERAL_SHOP["y"])
    clock.advance(5)
    coins = got["character"]["coins"]
    sold = client.post("/api/v1/shop/sell", headers=player,
                       json={**GENERAL_SHOP, "shop_id": "general", "item_code": "crop_carrot", "quantity": amount})
    assert sold.json()["character"]["coins"] == coins + 45 * amount
    clock.advance(1)
    bought = client.post("/api/v1/shop/buy", headers=player,
                         json={**GENERAL_SHOP, "shop_id": "general", "item_code": "seed_rice", "quantity": 2})
    assert bought.json()["character"]["coins"] == coins + 45 * amount - 30
    # Bán thứ không có trong túi -> lỗi, không mất xu
    clock.advance(1)
    none = client.post("/api/v1/shop/sell", headers=player,
                       json={**GENERAL_SHOP, "shop_id": "general", "item_code": "crop_pumpkin", "quantity": 1})
    assert none.json()["error_code"] == "NOT_ENOUGH_ITEMS"


def test_sell_many_at_once(client: TestClient, clock: FakeClock, player: dict[str, str]) -> None:
    """Chọn tất cả rồi bán: mọi loại bán trong một lần, quá 99 món cũng được; thiếu một món thì không bán gì."""
    from app.models import InventoryItem
    from app.services.inventory_service import quantity_of

    me, items = int(player["X-Test-Cid"]), {"crop_carrot": 120, "crop_sunflower": 4, "crop_rice": 2}
    place(client, me, "hub", **GENERAL_SHOP)
    with client.session_factory() as db:
        for code, qty in items.items():
            db.add(InventoryItem(character_id=me, item_code=code, quantity=qty))
        db.commit()

    def sell(want: dict[str, int]):
        clock.advance(1)
        return client.post("/api/v1/shop/sell-many", headers=player, json={**GENERAL_SHOP, "shop_id": "general", "items": want})

    coins = client.get("/api/v1/characters/me", headers=player).json()["character"]["coins"]
    assert sell({**items, "crop_rice": 3}).json()["error_code"] == "NOT_ENOUGH_ITEMS"
    assert sell({"crop_carrot": -5}).json()["error_code"] == "INVALID_QUANTITY"
    res = sell(items)
    assert res.status_code == 200, res.text
    prices = get_game_data().items
    assert res.json()["character"]["coins"] == coins + sum(prices[c].sell_price * q for c, q in items.items())
    with client.session_factory() as db:
        assert all(quantity_of(db, me, code) == 0 for code in items)
