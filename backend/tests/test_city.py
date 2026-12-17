"""Giai đoạn 7: vé xe, Thành phố Mây Xanh, tiệm thời trang theo mùa, salon."""
from __future__ import annotations

import json
import shutil
from datetime import datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.config import get_settings
from app.models import Character, CurrencyTransaction, ShopStock, TravelTicket
from app.services import basket_service, vitals_service
from app.services.environment import season_at
from app.services.game_data import GameData, GameDataError, get_game_data
from app.services.stock_service import _today, on_shelf, unit_price
from app.websocket.hub import hub
from tests.conftest import FakeClock, place
from tests.test_shopping import Player

API = "/api/v1"


def shop_of(shop_id: str):
    return next(s for s in get_game_data().shops.shops if s.id == shop_id)


class Traveler(Player):
    def stand(self, map_id: str, building: str) -> None:
        x, y = get_game_data().maps[map_id].building_door(building)
        self.pos = {"x": x, "y": y + 14}
        place(self.client, self.id, map_id, **self.pos)

    def ticket(self, line: str = "bus"):
        return self.call("POST", f"{API}/transport/tickets", {**self.pos, "line": line})

    def ride(self, ticket_id: int):
        return self.call("POST", f"{API}/transport/ride", {**self.pos, "ticket_id": ticket_id})

    def basket(self, shop: str, code: str, qty: int = 1):
        return self.call("PUT", f"{API}/shops/{shop}/basket", {**self.pos, "item_code": code, "quantity": qty})

    def checkout(self, shop: str):
        return self.call("POST", f"{API}/shops/{shop}/checkout", self.pos)

    def map_id(self) -> str:
        with self.client.session_factory() as db:
            return db.get(Character, self.id).map_id


@pytest.fixture()
def traveler(client: TestClient) -> Traveler:
    t = Traveler(client, "dulich")
    t.stand("hub", "Trạm Xe Làng")
    return t


def day_with(shop_id: str, code: str, now: datetime, season: str | None = None) -> datetime:
    """Ngày gần nhất tiệm bày món này (đúng mùa nếu có yêu cầu)."""
    cfg = get_game_data().environment
    shop = shop_of(shop_id)
    for i in range(2000):
        t = now + timedelta(minutes=cfg.clock.day_length_minutes * i)
        if (season is None or season_at(t, cfg).id == season) and shop.entry(code) in on_shelf(shop, t):
            return t
    raise AssertionError(f"{shop_id} không bao giờ bày {code}")


# ---------- Vé xe ----------
def test_round_trip_charges_and_logs(traveler: Traveler, clock: FakeClock) -> None:
    traveler.coins(100)
    bought = traveler.ticket().json()
    assert bought["ok"] and bought["character"]["coins"] == 85
    assert traveler.ticket().json()["error_code"] == "TICKET_EXISTS" and traveler.coins() == 85
    tid = bought["ticket"]["id"]
    res = traveler.ride(tid).json()
    assert (res["map_id"], res["character"]["map_id"]) == ("city", "city")
    with traveler.client.session_factory() as db:
        ticket = db.get(TravelTicket, tid)
        assert (ticket.from_map, ticket.to_map, ticket.price) == ("hub", "city", 15) and ticket.used_at == clock.now
        log = db.scalars(select(CurrencyTransaction).where(CurrencyTransaction.reason == "travel_ticket")).one()
        assert log.delta == -15
    # Vé đã dùng không quay về được, phải mua vé ở ga thành phố
    traveler.pos = {"x": res["character"]["x"], "y": res["character"]["y"]}
    clock.advance(5)
    assert traveler.ride(tid).json()["error_code"] == "WRONG_STATION"
    back = traveler.ticket("train").json()["ticket"]
    clock.advance(5)
    assert traveler.ride(back["id"]).json()["map_id"] == "hub"
    assert traveler.coins() == 85 - 35


def test_ticket_used_twice_or_stolen(traveler: Traveler, client: TestClient, clock: FakeClock) -> None:
    tid = traveler.ticket().json()["ticket"]["id"]
    thief = Traveler(client, "ketrom")
    thief.stand("hub", "Trạm Xe Làng")
    assert thief.ride(tid).json()["error_code"] == "NO_TICKET"
    assert traveler.ride(tid).status_code == 200
    traveler.stand("hub", "Trạm Xe Làng")
    clock.advance(5)
    assert traveler.ride(tid).json()["error_code"] == "TICKET_USED" and traveler.map_id() == "hub"


def test_expired_ticket(traveler: Traveler, clock: FakeClock) -> None:
    tid = traveler.ticket().json()["ticket"]["id"]
    clock.advance(get_game_data().travel.ticket_minutes * 60)
    assert traveler.call("GET", f"{API}/transport").json()["tickets"] == []
    assert traveler.ride(tid).json()["error_code"] == "TICKET_EXPIRED" and traveler.map_id() == "hub"
    assert traveler.ticket().status_code == 200  # vé cũ hết hạn thì mua vé mới được


def test_ticket_needs_money_and_station(traveler: Traveler) -> None:
    traveler.coins(14)
    assert traveler.ticket().json()["error_code"] == "NOT_ENOUGH_COINS" and traveler.coins() == 14
    traveler.coins(15)
    assert traveler.ticket("ufo").json()["error_code"] == "UNKNOWN_LINE"
    assert traveler.ticket().status_code == 200 and traveler.coins() == 0
    traveler.stand("hub", "Tạp Hóa Làng")
    traveler.coins(100)
    assert traveler.ticket("train").json()["error_code"] == "NOT_AT_STATION" and traveler.coins() == 100


def test_broke_player_can_get_home(traveler: Traveler, clock: FakeClock) -> None:
    traveler.stand("city", "Ga Mây Xanh")
    traveler.coins(3)
    assert traveler.ticket("train").json()["error_code"] == "NOT_ENOUGH_COINS"
    free = traveler.ticket().json()["ticket"]
    assert free["price"] == 0 and traveler.coins() == 3
    clock.advance(5)
    assert traveler.ride(free["id"]).json()["map_id"] == "hub"


# ---------- Tiệm thời trang ----------
def test_shop_list_and_wrong_map(traveler: Traveler) -> None:
    shops = {s["id"]: s for s in traveler.call("GET", f"{API}/shops").json()["shops"]}
    assert {i for i, s in shops.items() if s["map"] == "city"} == {"lumi", "nova", "hana", "atlas", "salon", "pharmacy_city"}
    assert traveler.basket("salon", "hair_style:wavy").json()["error_code"] == "WRONG_MAP"


def test_daily_rotation_and_season(clock: FakeClock) -> None:
    data = get_game_data()
    atlas = shop_of("atlas")
    day = timedelta(minutes=data.environment.clock.day_length_minutes)
    seen = set()
    for i in range(400):
        t = clock.now + day * i
        shelf = on_shelf(atlas, t)
        assert len(shelf) <= atlas.daily_items
        for e in shelf:
            seasons = data.wear[e.code].seasons
            assert not seasons or season_at(t, data.environment).id in seasons
        seen.add(frozenset(e.code for e in shelf))
    assert len(seen) > 5
    assert on_shelf(shop_of("general"), clock.now) == shop_of("general").catalog  # tiệm trong làng giữ nguyên


def test_price_by_season(traveler: Traveler, clock: FakeClock) -> None:
    atlas, code = shop_of("atlas"), "outfit:puffer_jacket"
    autumn = day_with("atlas", code, clock.now, "autumn")
    winter = day_with("atlas", code, clock.now, "winter")
    assert unit_price(atlas, atlas.entry(code), autumn)[0] == 256  # 320 giảm 20%
    assert unit_price(atlas, atlas.entry(code), winter) == (320, None)
    clock.now = autumn
    traveler.stand("city", "Atlas Outdoor")
    traveler.coins(1000)
    assert traveler.basket("atlas", code).json()["basket"]["total"] == 256
    assert traveler.checkout("atlas").status_code == 200
    assert traveler.coins() == 744 and code in traveler.owned()


def test_not_on_shelf_out_of_season(traveler: Traveler, clock: FakeClock) -> None:
    clock.now = day_with("atlas", "outfit:raincoat", clock.now, "summer")
    traveler.stand("city", "Atlas Outdoor")
    assert traveler.basket("atlas", "headwear:beanie").json()["error_code"] == "NOT_ON_SHELF"


def test_out_of_stock(traveler: Traveler, clock: FakeClock) -> None:
    code = "bottom:jogger"
    clock.now = day_with("nova", code, clock.now)
    traveler.stand("city", "Nova Street")
    traveler.coins(500)
    assert traveler.basket("nova", code).status_code == 200
    day = _today(clock.now)
    with traveler.client.session_factory() as db:
        db.add(ShopStock(shop_id="nova", item_code=code, day=day, sold=10))  # người khác mua hết
        db.commit()
    assert traveler.checkout("nova").json()["error_code"] == "OUT_OF_STOCK"
    assert traveler.coins() == 500 and code not in traveler.owned()


def test_keeper_advice_matches_weather(traveler: Traveler, clock: FakeClock, monkeypatch: pytest.MonkeyPatch) -> None:
    clock.now = day_with("atlas", "outfit:raincoat", clock.now, "summer")
    air = vitals_service.air_at(clock.now)
    monkeypatch.setattr(vitals_service, "air_at", lambda _t: type(air)("summer", 12, "rain"))
    assert basket_service.advice(shop_of("atlas"), set(), clock.now)["code"] == "outfit:raincoat"
    owned = basket_service.advice(shop_of("atlas"), {"outfit:raincoat"}, clock.now)
    assert owned is None or owned["code"] != "outfit:raincoat"


# ---------- Salon ----------
def test_salon_saves_to_wardrobe_and_applies(traveler: Traveler, clock: FakeClock) -> None:
    def change(**hair: str):
        return traveler.call("POST", f"{API}/shops/salon/hair", {**traveler.pos, **hair}).json()

    assert change(hair_style="short")["ok"] is False  # chưa vào salon
    traveler.stand("city", "Kéo Vàng Salon")
    assert change(hair_color="#c4cad8")["error_code"] == "NOT_OWNED"  # màu nhuộm chưa mua
    assert change(hair_style="short")["error_code"] == change(hair_color="#2f2a3a")["error_code"] == "NOT_OWNED"  # kiểu, màu cơ bản cũng phải mua
    traveler.coins(1000)
    tried = traveler.call("POST", f"{API}/shops/salon/try-on", {**traveler.pos, "item_codes": ["hair_style:wavy", "hair_color:silver"]}).json()
    assert (tried["slots"]["hair_style"], tried["hair_color"]) == ("wavy", "#c4cad8") and traveler.owned() == set()
    traveler.basket("salon", "hair_style:bob")
    traveler.basket("salon", "hair_style:wavy")  # chọn kiểu khác thì thay kiểu trước, và không cầm giỏ trên tay
    picked = traveler.basket("salon", "hair_color:rose").json()["basket"]
    assert [(i["code"], i["name"]) for i in picked["items"]] == [("hair_style:wavy", "Xoăn dài"), ("hair_color:rose", "Nhuộm màu hồng khói")]
    assert picked["held"] is None
    total = traveler.basket("salon", "hair_color:silver").json()["basket"]["total"]
    ch = traveler.checkout("salon").json()["character"]
    assert (ch["hair_style"], ch["hair_color"], ch["coins"]) == ("wavy", "#c4cad8", 1000 - total)
    assert traveler.owned() == {"hair_style:wavy", "hair_color:silver"}
    # Kiểu đã làm: ghé salon đổi qua đổi lại không mất xu
    ch = change(hair_style="classic", hair_color="#5b4636")["character"]
    assert (ch["hair_style"], ch["hair_color"]) == ("classic", "#5b4636")
    ch = change(hair_style="wavy", hair_color="#c4cad8")["character"]
    assert (ch["hair_style"], ch["hair_color"], ch["coins"]) == ("wavy", "#c4cad8", 1000 - total)


def test_city_clothes_not_free_at_creation(client: TestClient) -> None:
    token = client.post(f"{API}/auth/register", json={"username": "nguoimoi", "password": "matkhau123"}).json()["access_token"]
    body = {"name": "Người Mới", "hair_color": "#5b4636", "shirt_color": "#ffb3c7", "outfit": "puffer_jacket"}
    res = client.post(f"{API}/characters", json=body, headers={"Authorization": f"Bearer {token}"})
    assert res.json()["error_code"] == "SHOP_ONLY"


# ---------- Thành phố ----------
def test_city_room_pharmacy_and_temperature(traveler: Traveler, client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    traveler.stand("city", "Nhà Thuốc Mây Xanh")
    assert traveler.call("POST", f"{API}/shop/buy", {**traveler.pos, "shop_id": "pharmacy_city", "item_code": "med_" + get_game_data().medicines.medicines[0].id,
                                                    "quantity": 1}).status_code == 200
    env = [client.get(f"{API}/world/environment{q}").json()["temperature"] for q in ("", "?map=city")]
    assert env[1] - env[0] == pytest.approx(2)
    monkeypatch.setattr(hub, "session_factory", client.session_factory)
    friend = Traveler(client, "banphuong")
    friend.stand("city", "Ga Mây Xanh")
    with client.websocket_connect("/ws") as a, client.websocket_connect("/ws") as b:
        for ws, who in ((a, traveler), (b, friend)):
            ws.send_json({"type": "auth", "token": who.token})
            welcome = ws.receive_json()
            assert (welcome["room"], welcome["room_name"]) == ("thanh_pho", "Thành phố Mây Xanh")
        assert hub.peers[traveler.id].space == hub.peers[friend.id].space == "thanh_pho"
        a.send_json({"type": "chat", "text": "xin chào"})
        while (msg := b.receive_json())["type"] != "chat":
            pass
        assert msg["text"] == "xin chào"


def test_new_clothing_only_needs_json_and_png(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Thêm một dòng clothing.json + một file PNG là món có trong tủ, trên kệ và có ảnh."""
    settings = get_settings()
    data_dir, front = tmp_path / "data", tmp_path / "frontend"
    shutil.copytree(settings.data_dir, data_dir)
    (front / "assets" / "clothing").mkdir(parents=True)
    path = data_dir / "clothing.json"
    raw = json.loads(path.read_text(encoding="utf-8"))
    item = {"id": "cape_red", "name": "Áo choàng đỏ", "shop": "nova", "type": "outfit", "price": 200, "weight_kg": 0.4, "layer": "cape_red.png"}
    raw["items"].append(item)
    path.write_text(json.dumps(raw), encoding="utf-8")
    monkeypatch.setattr(settings, "frontend_dir", front)
    before = GameData(data_dir)
    (front / "assets" / "clothing" / "cape_red.png").write_bytes(b"png")
    after = GameData(data_dir)
    assert "outfit:cape_red" in after.wear and before.version != after.version
    assert next(s for s in after.shops.shops if s.id == "nova").entry("outfit:cape_red").price == 200
    layers = [next(o for o in d.public_payload()["character"]["outfits"] if o["id"] == "cape_red")["layer"] for d in (before, after)]
    assert layers == [None, "cape_red.png"]
    raw["items"].append(item)
    path.write_text(json.dumps(raw), encoding="utf-8")
    with pytest.raises(GameDataError):
        GameData(data_dir)
