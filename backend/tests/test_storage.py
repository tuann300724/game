"""Giai đoạn 6C: khối lượng mang theo, balo, kho đồ ở nhà, giao hàng về nhà."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.models import Character, House, InventoryItem, PlacedFurniture, StorageContainer, StorageItem
from app.services import fishing_service, vitals_service, vitals_sim as sim
from app.services.errors import GameError
from app.services.game_data import get_game_data
from app.services.inventory_service import add_item, bag_load, contents_of, quantity_of
from app.websocket.hub import hub
from tests.conftest import FakeClock, place
from tests.test_gameplay_api import cast_at
from tests.test_housing import give_furniture, go_to_lot, set_stats
from tests.test_shopping import SHOP, Player

pytestmark = pytest.mark.usefixtures("empty_house")
PUMPKIN = "crop_pumpkin"  # 3 kg


@pytest.fixture()
def player(client: TestClient) -> Player:
    p = Player(client, "mangvac")
    p.coins(5000)
    with client.session_factory() as db:  # túi trống cho dễ tính
        for row in db.scalars(select(InventoryItem).where(InventoryItem.character_id == p.id)):
            db.delete(row)
        db.commit()
    return p


def give(p: Player, code: str, qty: int) -> None:
    with p.client.session_factory() as db:
        add_item(db, p.id, code, qty)
        db.commit()


def bag(p: Player) -> dict[str, int]:
    with p.client.session_factory() as db:
        return contents_of(db, p.id)


def furnish(p: Player, *furniture: str) -> list[dict]:
    """Đặt tủ/hòm trong nhà, đưa nhân vật về đảo nhà, trả về các ngăn kho."""
    give_furniture(p.client, p.id, {f: furniture.count(f) for f in furniture})
    place(p.client, p.id, "home", **{"x": get_game_data().home.spawn.x, "y": get_game_data().home.spawn.y})
    ops = [{"op": "place", "temp_id": f"t{i}", "furniture_id": f, "x": i * 2, "y": 8} for i, f in enumerate(furniture)]
    res = p.call("PUT", "/api/v1/houses/me/interior", {"ops": ops})
    assert res.status_code == 200, res.text
    return storage(p)


def storage(p: Player) -> list[dict]:
    return p.call("GET", "/api/v1/storage").json()["storage"]["containers"]


def move(p: Player, cid: int, direction: str, code: str, qty: object):
    return p.call("POST", f"/api/v1/storage/{cid}/transfer", {"direction": direction, "item_code": code, "quantity": qty})


# ---------- Khối lượng ----------
def test_weight_and_slot_limits(player: Player) -> None:
    carry = get_game_data().carry
    assert carry.measure({PUMPKIN: 2, "seed_carrot": 51}) == (pytest.approx(7.02), 3)
    give(player, PUMPKIN, 6)  # 18/20 kg
    with player.client.session_factory() as db:
        with pytest.raises(GameError) as err:
            add_item(db, player.id, PUMPKIN, 1)
        assert err.value.error_code == "BAG_FULL" and "kg" in err.value.message
        add_item(db, player.id, "crop_carrot", 10)  # vừa đúng 20 kg
        assert bag_load(db, player.id).ratio == pytest.approx(1)
        with pytest.raises(GameError):
            add_item(db, player.id, "seed_carrot", 1)
        db.rollback()
    # Hết ô dù còn nhẹ
    assert carry.room_for({f"x{i}": 1 for i in range(16)}, "seed_rice", 20, 16) == 0
    assert carry.room_for({"seed_rice": 49, **{f"x{i}": 1 for i in range(15)}}, "seed_rice", 20, 16) == 1


def test_load_slows_and_tires() -> None:
    data = get_game_data()
    rules = data.carry.load
    light, heavy = sim.State(), sim.State(heavy=True)
    assert sim.speed_mult(data, light) == 1 and sim.speed_mult(data, heavy) == rules.speed_mult
    assert sim.stamina_mult(data, heavy) == pytest.approx(sim.stamina_mult(data, light) * rules.stamina_mult)
    assert sim.speed_mult(data, sim.State(heavy=True, relaxed=True)) == 1, "chế độ thư giãn không bị chậm"


def test_load_levels_reach_vitals(player: Player) -> None:
    def vitals() -> dict:
        return player.call("GET", "/api/v1/characters/me").json()["character"]["vitals"]

    give(player, PUMPKIN, 4)  # 60%
    v = vitals()
    assert (v["load"]["heavy"], v["speed_mult"], v["load"]["weight"], v["load"]["max_weight"]) == (False, 1, 12, 20)
    give(player, "crop_carrot", 10)  # đúng 70%
    v = vitals()
    assert v["load"]["heavy"] and v["speed_mult"] == get_game_data().carry.load.speed_mult


def test_heavy_bag_costs_more_stamina(player: Player, clock: FakeClock) -> None:
    def cost() -> float:
        with player.client.session_factory() as db:
            c = db.get(Character, player.id)
            s = vitals_service.settle(db, c)
            s.row.stamina = 80
            db.flush()
            vitals_service.spend(db, c, "till", "farm_action")
            left = s.row.stamina
            db.rollback()
            return 80 - left

    light = cost()
    give(player, PUMPKIN, 5)
    assert cost() == pytest.approx(light * get_game_data().carry.load.stamina_mult)


def test_bag_upgrade(player: Player, clock: FakeClock) -> None:
    url = "/api/v1/inventory/bag/upgrade"
    player.coins(100)
    assert player.call("POST", url, player.pos).json()["error_code"] == "NOT_ENOUGH_COINS"
    player.coins(5000)
    for level in (2, 3):
        clock.advance(1)
        res = player.call("POST", url, player.pos).json()
        assert res["character"]["vitals"]["load"]["level"] == level, res
    assert player.coins() == 5000 - sum(b.price for b in get_game_data().carry.backpacks)
    clock.advance(1)
    assert player.call("POST", url, player.pos).json()["error_code"] == "BAG_MAX"


def test_cast_refused_when_bag_full(player: Player, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(fishing_service, "location_at", lambda *a: "sea")
    give(player, "bait_worm", 1)
    monkeypatch.setattr(fishing_service, "bag_room", lambda *a: 0)
    assert player.call("POST", "/api/v1/fishing/cast", cast_at(player.pos)).json()["error_code"] == "BAG_FULL"


# ---------- Kho ----------
def test_transfer_both_ways(player: Player) -> None:
    chest = furnish(player, "hom_go")[0]
    give(player, PUMPKIN, 5)
    res = move(player, chest["id"], "store", PUMPKIN, 3).json()
    assert res["inventory"] == [{"item_code": PUMPKIN, "quantity": 2}]
    box = res["storage"]["containers"][0]
    assert (box["weight"], box["slots"], box["items"]) == (9, 1, [{"item_code": PUMPKIN, "quantity": 3}])
    assert res["character"]["vitals"]["load"]["weight"] == 6
    assert move(player, chest["id"], "take", PUMPKIN, 4).json()["error_code"] == "NOT_ENOUGH_ITEMS"
    assert move(player, chest["id"], "take", PUMPKIN, 3).json()["storage"]["containers"][0]["items"] == []
    assert bag(player) == {PUMPKIN: 5}


def test_bad_quantities_rejected(player: Player) -> None:
    chest = furnish(player, "hom_go")[0]
    give(player, PUMPKIN, 2)
    for qty in (-1, 0, 1.5, "2", 10_000):
        assert move(player, chest["id"], "store", PUMPKIN, qty).status_code == 422, qty
    assert move(player, chest["id"], "store", PUMPKIN, 3).json()["error_code"] == "NOT_ENOUGH_ITEMS"
    assert bag(player) == {PUMPKIN: 2}


def test_over_capacity_rejected(player: Player) -> None:
    chest = furnish(player, "hom_go")[0]
    with player.client.session_factory() as db:
        db.get(Character, player.id).bag_level = 3
        db.commit()
    give(player, PUMPKIN, 16)  # 48 kg, hòm chứa 45 kg
    assert chest["max_weight"] == 45
    assert move(player, chest["id"], "store", PUMPKIN, 16).json()["error_code"] == "STORAGE_FULL"
    assert bag(player) == {PUMPKIN: 16} and storage(player)[0]["items"] == [], "lỗi thì không chuyển gì"
    res = player.call("POST", f"/api/v1/storage/{chest['id']}/store-all").json()
    assert res["inventory"] == [{"item_code": PUMPKIN, "quantity": 1}]
    # Lấy ra quá sức balo cũng bị từ chối
    with player.client.session_factory() as db:
        db.get(Character, player.id).bag_level = 1
        db.commit()
    assert move(player, chest["id"], "take", PUMPKIN, 15).json()["error_code"] == "BAG_FULL"
    assert storage(player)[0]["items"] == [{"item_code": PUMPKIN, "quantity": 15}]


def test_only_owner_at_home(client: TestClient, player: Player, monkeypatch: pytest.MonkeyPatch) -> None:
    chest = furnish(player, "hom_go")[0]
    give(player, PUMPKIN, 2)
    move(player, chest["id"], "store", PUMPKIN, 1)
    thief = Player(client, "nguoila")
    assert storage(thief) == []
    place(client, thief.id, "home", x=get_game_data().home.spawn.x, y=get_game_data().home.spawn.y)
    res = move(thief, chest["id"], "take", PUMPKIN, 1)
    assert (res.status_code, res.json()["error_code"]) == (403, "NOT_YOUR_STORAGE")
    assert client.get("/api/v1/storage").status_code == 401
    # Chủ nhà đang ở Sảnh, hoặc online mà đứng ngoài sân, cũng không với tới kho
    place(client, player.id, "hub", **player.pos)
    assert move(player, chest["id"], "take", PUMPKIN, 1).json()["error_code"] == "NOT_AT_HOME"
    place(client, player.id, "home", x=get_game_data().home.spawn.x, y=get_game_data().home.spawn.y)
    monkeypatch.setattr(hub, "session_factory", client.session_factory)
    with client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "auth", "token": player.token})
        assert ws.receive_json()["type"] == "welcome"
        assert move(player, chest["id"], "take", PUMPKIN, 1).json()["error_code"] == "NOT_AT_HOME"
        with client.session_factory() as db:
            hub.peers[player.id].scene = f"house:{db.scalar(select(House.id).where(House.owner_id == player.id))}"
        assert move(player, chest["id"], "take", PUMPKIN, 1).status_code == 200


def test_furniture_with_items_cannot_be_packed(player: Player, clock: FakeClock) -> None:
    chest = furnish(player, "hom_go")[0]
    give(player, PUMPKIN, 2)
    move(player, chest["id"], "store", PUMPKIN, 2)
    pack = {"ops": [{"op": "store", "id": chest["placed_id"]}]}
    clock.advance(1)
    assert player.call("PUT", "/api/v1/houses/me/interior", pack).json()["error_code"] == "CONTAINER_NOT_EMPTY"
    # Bày lại theo bố cục: món nội thất được tạo mới nhưng đồ trong hòm còn nguyên
    player.call("PUT", "/api/v1/houses/me/layouts/1", {"name": "A"})
    clock.advance(1)
    assert player.call("POST", "/api/v1/houses/me/layouts/1/load").status_code == 200
    again = storage(player)
    assert [(c["id"], c["items"]) for c in again] == [(chest["id"], [{"item_code": PUMPKIN, "quantity": 2}])]
    move(player, chest["id"], "take", PUMPKIN, 2)
    clock.advance(1)
    pack = {"ops": [{"op": "store", "id": again[0]["placed_id"]}]}
    assert player.call("PUT", "/api/v1/houses/me/interior", pack).status_code == 200
    assert storage(player) == []


def test_bigger_house_bigger_storage(player: Player, clock: FakeClock) -> None:
    before = furnish(player, "tu_lon")[0]
    set_stats(player.client, player.id, coins=100_000, level=10)
    pos = go_to_lot(player.client, clock, player.headers)
    res = player.call("POST", "/api/v1/houses/me/upgrade", {**pos, "template_id": "biet_thu"})
    assert res.status_code == 200, res.text
    after = storage(player)[0]
    assert after["id"] == before["id"]
    assert (after["max_weight"], after["max_slots"]) == (300, 80) and before["max_weight"] == 225


# ---------- Giao hàng ----------
def to_shop(p: Player) -> None:
    place(p.client, p.id, "hub", **p.pos)


def pay_delivery(p: Player):
    return p.call("POST", f"{SHOP}/checkout", {**p.pos, "deliver": True})


def test_delivery_goes_to_storage_with_fee(player: Player) -> None:
    furnish(player, "hom_go")
    to_shop(player)
    basket = player.put("seed_carrot", 10).json()["basket"]
    coins = player.coins()
    assert basket["weight"] == pytest.approx(0.2) and basket["delivery_fee"] == 11
    res = pay_delivery(player)
    assert res.status_code == 200, res.text
    assert player.coins() == coins - basket["total"] - 11
    assert bag(player) == {} and storage(player)[0]["items"] == [{"item_code": "seed_carrot", "quantity": 10}]


def test_delivery_needs_room(player: Player) -> None:
    player.put("seed_carrot", 2)
    coins = player.coins()
    assert pay_delivery(player).json()["error_code"] == "NO_STORAGE"
    cid = furnish(player, "hom_go")[0]["id"]
    with player.client.session_factory() as db:
        db.add(StorageItem(container_id=cid, item_code=PUMPKIN, quantity=15))  # đầy 45 kg
        db.commit()
    to_shop(player)
    assert pay_delivery(player).json()["error_code"] == "STORAGE_FULL"
    assert player.coins() == coins and bag(player) == {}
    basket = player.call("GET", SHOP).json()["basket"]
    assert basket["count"] == 2, "kho đầy thì giỏ và xu còn nguyên"
    assert player.pay().status_code == 200, "vẫn mua mang theo được"


def test_delivery_splits_across_containers(player: Player) -> None:
    from app.services.storage_service import deliver

    furnish(player, "hom_go", "hom_go")
    with player.client.session_factory() as db:
        deliver(db, db.get(Character, player.id), {PUMPKIN: 20})
        db.commit()
        assert sorted(db.scalars(select(StorageItem.quantity))) == [5, 15]
        assert db.scalar(select(func.count()).select_from(StorageContainer)) == 2
        assert db.scalar(select(func.count()).select_from(PlacedFurniture)) == 2


def test_pharmacy_delivery(player: Player, clock: FakeClock) -> None:
    furnish(player, "tu_nho")
    x, y = get_game_data().world.building_door("Nhà Thuốc")
    place(player.client, player.id, "hub", x=x, y=y + 14)
    res = player.call("POST", "/api/v1/shop/buy", {"x": x, "y": y + 14, "shop_id": "pharmacy", "item_code": "med_vitamin",
                                                   "quantity": 2, "deliver": True})
    assert res.status_code == 200, res.text
    with player.client.session_factory() as db:
        assert quantity_of(db, player.id, "med_vitamin") == 0
    assert storage(player)[0]["items"] == [{"item_code": "med_vitamin", "quantity": 2}]
