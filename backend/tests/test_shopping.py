"""Giai đoạn 6B: tủ đồ, đồ một mảnh, bộ trang phục, giỏ mua sắm, giá và tồn kho."""
from __future__ import annotations

from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.models import Character, CurrencyTransaction, ShoppingBasket, ShopStock, WardrobeItem
from app.services import basket_service, vitals_service, wardrobe_service
from app.services.errors import GameError
from app.services.game_data import get_game_data
from app.services.inventory_service import quantity_of
from app.services.stock_service import take_stock, unit_price
from app.services.wardrobe_service import put_on
from app.websocket.hub import hub
from tests.conftest import FakeClock, place

SHOP = "/api/v1/shops/general"
WARDROBE = "/api/v1/wardrobe"


class Player:
    def __init__(self, client: TestClient, name: str) -> None:
        self.client = client
        res = client.post("/api/v1/auth/register", json={"username": name, "password": "matkhau123"})
        self.token = res.json()["access_token"]
        self.headers = {"Authorization": f"Bearer {self.token}"}
        res = self.call("POST", "/api/v1/characters", {"name": name, "hair_color": "#5b4636", "shirt_color": "#ffb3c7"})
        assert res.status_code == 201, res.text
        self.id = res.json()["character"]["id"]
        self.gifted: set[str] = set()
        self.gifted = self.owned()  # bộ đồ và tóc chọn lúc tạo nhân vật
        x, y = get_game_data().world.building_door("Tạp Hóa Làng")
        self.pos = {"x": x, "y": y + 14}
        place(client, self.id, "hub", **self.pos)

    def call(self, method: str, url: str, body: dict | None = None):
        return self.client.request(method, url, json=body, headers=self.headers)

    def put(self, code: str, qty: int = 1, **extra):
        return self.call("PUT", f"{SHOP}/basket", {**self.pos, "item_code": code, "quantity": qty, **extra})

    def pay(self):
        return self.call("POST", f"{SHOP}/checkout", self.pos)

    def coins(self, value: int | None = None) -> int:
        with self.client.session_factory() as db:
            c = db.get(Character, self.id)
            if value is not None:
                c.coins = value
                db.commit()
            return c.coins

    def go_home(self) -> None:
        place(self.client, self.id, "home", self.pos["x"], self.pos["y"])

    def wear(self, *codes: str):
        return self.call("POST", f"{WARDROBE}/wear", {"item_codes": list(codes)})

    def give(self, *codes: str) -> None:
        with self.client.session_factory() as db:
            for code in codes:
                wardrobe_service.grant(db, self.id, code)
            db.commit()

    def owned(self) -> set[str]:
        """Món có thêm sau khi tạo nhân vật."""
        with self.client.session_factory() as db:
            return set(db.scalars(select(WardrobeItem.item_code).where(WardrobeItem.character_id == self.id))) - self.gifted


@pytest.fixture()
def player(client: TestClient) -> Player:
    return Player(client, "muasam")


def price_of(code: str, now: datetime) -> int:
    shop = next(s for s in get_game_data().shops.shops if s.id == "general")
    return unit_price(shop, shop.entry(code), now)[0]


def test_checkout_pays_once_and_delivers(player: Player, clock: FakeClock) -> None:
    coat, seed = price_of("outfit:raincoat", clock.now), price_of("seed_carrot", clock.now)
    before = player.coins(1000)
    with player.client.session_factory() as db:
        seeds = quantity_of(db, player.id, "seed_carrot")
    assert player.put("outfit:raincoat").json()["basket"]["held"] == "basket"
    basket = player.put("seed_carrot", 3).json()["basket"]
    assert (basket["count"], basket["total"], basket["held"]) == (4, coat + 3 * seed, "bag_small")
    assert player.put("seed_carrot", 8).json()["basket"]["held"] == "bag_large"
    assert player.put("seed_carrot", 3).json()["basket"]["count"] == 4
    assert player.coins() == before, "bỏ vào giỏ chưa trừ xu"

    res = player.pay()
    assert res.status_code == 200, res.text
    assert res.json()["character"]["coins"] == before - coat - 3 * seed
    assert "outfit:raincoat" in player.owned()
    with player.client.session_factory() as db:
        assert quantity_of(db, player.id, "seed_carrot") == seeds + 3
        assert db.get(ShoppingBasket, player.id) is None
        assert db.get(ShopStock, ("general", "outfit:raincoat")).sold == 1
    assert player.pay().json()["error_code"] == "EMPTY_BASKET"
    assert player.put("outfit:raincoat").json()["error_code"] == "ALREADY_OWNED"


def test_not_enough_coins_changes_nothing(player: Player) -> None:
    player.coins(100)
    player.put("outfit:raincoat")
    player.put("seed_carrot", 2)
    res = player.pay()
    assert (res.status_code, res.json()["error_code"]) == (409, "NOT_ENOUGH_COINS")
    assert player.coins() == 100 and not player.owned()
    with player.client.session_factory() as db:
        assert db.get(ShopStock, ("general", "outfit:raincoat")) is None
        assert len(db.get(ShoppingBasket, player.id).items) == 2, "giỏ còn nguyên để bớt món"


def test_failure_midway_rolls_back(player: Player, monkeypatch: pytest.MonkeyPatch) -> None:
    """Lỗi sau khi đã trừ xu, trừ kho: mọi thứ phải trở lại như cũ."""
    player.coins(1000)
    player.put("outfit:raincoat")
    player.put("seed_carrot", 2)

    def broken(*_args):
        raise GameError("STACK_FULL", "Túi đầy.", 409)

    monkeypatch.setattr(basket_service, "add_item", broken)
    assert player.pay().json()["error_code"] == "STACK_FULL"
    assert player.coins() == 1000 and not player.owned()
    with player.client.session_factory() as db:
        assert db.get(ShopStock, ("general", "outfit:raincoat")) is None
        assert db.scalar(select(CurrencyTransaction).where(CurrencyTransaction.reason == "shop_checkout")) is None
        assert db.get(ShoppingBasket, player.id) is not None


def test_basket_expires(player: Player, clock: FakeClock) -> None:
    player.coins(1000)
    player.put("outfit:raincoat")
    clock.advance(get_game_data().shops.basket.expires_minutes * 60 + 1)
    assert player.call("GET", SHOP).json()["basket"] is None
    assert player.pay().json()["error_code"] == "BASKET_EXPIRED"
    assert player.pay().json()["error_code"] == "EMPTY_BASKET"
    assert player.coins() == 1000 and not player.owned()


def test_price_comes_from_server_and_is_held(player: Player, clock: FakeClock, monkeypatch: pytest.MonkeyPatch) -> None:
    price = price_of("outfit:raincoat", clock.now)
    basket = player.put("outfit:raincoat", price=1).json()["basket"]
    assert basket["total"] == price
    # Giá đổi giữa chừng: món đã trong giỏ vẫn tính giá lúc bỏ vào
    shop = next(s for s in get_game_data().shops.shops if s.id == "general")
    monkeypatch.setattr(shop.entry("outfit:raincoat"), "price", 999)
    player.coins(1000)
    assert player.pay().json()["total"] == price


def test_seasonal_discount() -> None:
    cfg = get_game_data().environment
    prices = {price_of("outfit:puffer", cfg.clock.epoch + timedelta(days=cfg.seasons.length_days * i + 1)) for i in range(4)}
    assert prices == {260, 182}


def test_daily_stock(player: Player, clock: FakeClock) -> None:
    shop = next(s for s in get_game_data().shops.shops if s.id == "general")
    entry = shop.entry("accessory:backpack_black")
    player.coins(1000)
    player.put(entry.code)
    with player.client.session_factory() as db:
        take_stock(db, shop, entry, entry.daily_stock, clock.now)
        with pytest.raises(GameError, match="không còn đủ hàng"):
            take_stock(db, shop, entry, 1, clock.now)
        db.commit()
    # Người khác mua hết trong lúc mình cầm giỏ
    assert player.pay().json()["error_code"] == "OUT_OF_STOCK"
    assert player.coins() == 1000 and not player.owned()
    clock.advance(86400)
    assert next(i for i in player.call("GET", SHOP).json()["items"] if i["code"] == entry.code)["stock"] == entry.daily_stock


def test_basket_rules(player: Player) -> None:
    assert player.put("outfit:raincoat", 2).json()["error_code"] == "ONE_PER_WEAR"
    assert player.put("seed_carrot", 31).json()["error_code"] == "BASKET_FULL"
    assert player.put("outfit:varsity").json()["error_code"] == "NOT_FOR_SALE"
    assert player.put("seed_carrot", 1).status_code == 200
    assert player.put("seed_carrot", 0).json()["basket"] is None
    far = get_game_data().world.arrival
    place(player.client, player.id, "hub", far.x, far.y)
    player.pos = {"x": far.x, "y": far.y}
    assert player.put("seed_carrot", 1).json()["error_code"] == "NOT_IN_SHOP"


def test_leaving_shop_cancels_basket(player: Player) -> None:
    client = player.client
    old = hub.session_factory
    hub.session_factory = client.session_factory
    try:
        with client.websocket_connect("/ws") as ws:
            ws.send_json({"type": "auth", "token": player.token})
            assert ws.receive_json()["type"] == "welcome"
            assert player.put("seed_carrot", 1).json()["error_code"] == "NOT_IN_SHOP", "đứng ngoài cửa thì chưa mua được"

            def scene(name: str) -> None:
                ws.send_json({"type": "scene", "scene": name})
                ws.send_json({"type": "ping", "t": name})
                while ws.receive_json().get("t") != name:
                    pass

            scene("shop:Tạp Hóa Làng")
            assert player.put("seed_carrot", 1).status_code == 200
            assert hub.peers[player.id].public()["h"] == "basket"
            scene("island")
            assert hub.peers[player.id].public()["h"] is None
            for _ in range(200):
                with client.session_factory() as db:
                    if db.get(ShoppingBasket, player.id) is None:
                        break
            else:
                pytest.fail("giỏ chưa bị hủy")
    finally:
        hub.session_factory = old


def test_wear_only_owned_and_only_at_home(player: Player) -> None:
    player.coins(1000)
    player.put("outfit:puffer")
    player.pay()
    res = player.wear("outfit:puffer")  # còn đứng ngoài phố
    assert (res.status_code, res.json()["error_code"]) == (409, "NOT_AT_HOME")
    assert player.call("GET", WARDROBE).json()["wardrobe"]["at_home"] is False
    player.go_home()
    assert player.wear("outfit:puffer").json()["character"]["outfit"] == "puffer"
    res = player.wear("outfit:raincoat")
    assert (res.status_code, res.json()["error_code"]) == (403, "NOT_OWNED")
    for code in ("hair_style:short", "hair_color:silver"):
        assert player.wear(code).json()["error_code"] == "SALON_ONLY"


def test_home_is_own_island_or_own_house(player: Player, monkeypatch: pytest.MonkeyPatch) -> None:
    from types import SimpleNamespace

    mine = player.call("GET", "/api/v1/houses/me").json()["house"]["id"]
    for map_id, scene, home in (("home", "island", True), ("hub", "island", False), ("home", f"house:{mine}", True),
                                ("home", f"house:{mine + 1}", False)):
        with monkeypatch.context() as m, player.client.session_factory() as db:
            m.setitem(hub.peers, player.id, SimpleNamespace(map_id=map_id, scene=scene))
            assert wardrobe_service.at_home(db, db.get(Character, player.id)) is home, (map_id, scene)


def test_one_piece_takes_top_and_bottom(player: Player) -> None:
    base = {"hair_style": "short", "outfit": "tee", "bottom": "jeans", "shoes": "white"}
    dressed = put_on(base, ["outfit:jumpsuit"])
    assert dressed == {"hair_style": "short", "outfit": "jumpsuit", "shoes": "white"}
    assert put_on(dressed, ["bottom:jeans"]) == base
    with pytest.raises(GameError) as err:
        put_on(base, ["outfit:jumpsuit", "bottom:jeans"])
    assert err.value.error_code == "SLOT_CONFLICT"
    player.go_home()
    player.give("outfit:dress", "outfit:hoodie")
    worn = player.wear("outfit:dress").json()["wardrobe"]["worn"]
    assert worn["outfit"] == "dress" and "bottom" not in worn
    worn = player.wear("outfit:hoodie").json()["wardrobe"]["worn"]
    assert worn["bottom"] == "jeans", "cởi đồ một mảnh thì mặc lại quần mặc định"


def test_nothing_is_free(player: Player) -> None:
    """Chỉ có bộ chọn lúc tạo; món nào cũng phải mua được; áo/quần bù vào phải là món đã có."""
    data = get_game_data()
    assert player.gifted == {"hair_style:classic", "hair_color:chestnut", "outfit:tee", "bottom:jeans", "shoes:white"}
    sold = {e.code for s in data.shops.shops for e in s.catalog}
    uniforms = {c for job in data.jobs.jobs.values() for c in job.uniforms.values()}  # tặng khi lên bậc nghề
    assert {c for c in data.wear if not c.endswith(":none")} <= sold | uniforms
    player.go_home()
    assert player.wear("outfit:hoodie").json()["error_code"] == "NOT_OWNED"
    player.give("outfit:dress", "outfit:hoodie", "bottom:leggings")
    with player.client.session_factory() as db:  # như người chọn váy liền lúc tạo: không có áo thun, quần jean
        for code in ("outfit:tee", "bottom:jeans"):
            db.delete(db.get(WardrobeItem, (player.id, code)))
        db.commit()
    assert player.wear("outfit:dress").status_code == 200
    worn = player.wear("outfit:hoodie").json()["wardrobe"]["worn"]
    assert (worn["outfit"], worn["bottom"]) == ("hoodie", "leggings")
    player.wear("outfit:dress")
    with player.client.session_factory() as db:
        db.delete(db.get(WardrobeItem, (player.id, "outfit:hoodie")))
        db.commit()
    assert player.wear("bottom:leggings").json()["error_code"] == "NOTHING_TO_WEAR"


def test_presets(player: Player) -> None:
    player.go_home()
    player.give("outfit:hoodie", "bottom:shorts_denim", "outfit:dress", "hair_style:short")
    player.wear("outfit:hoodie", "bottom:shorts_denim")
    saved = player.call("PUT", f"{WARDROBE}/presets/1", {"name": "  Đi   chơi "}).json()["wardrobe"]["presets"]
    assert [(p["slot"], p["name"], p["slots"]["outfit"]) for p in saved] == [(1, "Đi chơi", "hoodie")]
    player.wear("outfit:dress")
    with player.client.session_factory() as db:
        db.get(Character, player.id).hair_style = "short"  # vừa cắt tóc ở salon
        db.commit()
    worn = player.call("POST", f"{WARDROBE}/presets/1/wear").json()["wardrobe"]["worn"]
    assert (worn["outfit"], worn["bottom"], worn["hair_style"]) == ("hoodie", "shorts_denim", "short")
    assert player.call("POST", f"{WARDROBE}/presets/2/wear").json()["error_code"] == "NO_PRESET"
    assert player.call("PUT", f"{WARDROBE}/presets/99", {"name": "x"}).json()["error_code"] == "INVALID_SLOT"
    assert player.call("DELETE", f"{WARDROBE}/presets/1").json()["wardrobe"]["presets"] == []


def test_try_on_costs_nothing(player: Player) -> None:
    coins = player.coins()
    res = player.call("POST", f"{SHOP}/try-on", {**player.pos, "item_codes": ["outfit:puffer"]}).json()
    assert res["slots"]["outfit"] == "puffer"
    assert res["gear"]["insulation"] > res["current_gear"]["insulation"]
    assert player.coins() == coins and not player.owned()
    assert player.call("GET", WARDROBE).json()["wardrobe"]["worn"]["outfit"] == "tee"


def test_body_temperature_follows_outfit(player: Player, clock: FakeClock, monkeypatch: pytest.MonkeyPatch) -> None:
    """Cùng một đêm đông: mặc áo phao đã mua thì ấm hơn áo thun."""
    from app.services import vitals_sim as sim

    monkeypatch.setattr(vitals_service, "air_at", lambda _t: sim.Air("winter", 21, "sunny"))
    player.coins(1000)
    player.put("outfit:puffer")
    assert player.pay().status_code == 200
    player.go_home()

    def after_night(outfit: str) -> float:
        with player.client.session_factory() as db:
            vitals_service._claim(db, player.id).body_temp = 37
            db.commit()
        assert player.wear(f"outfit:{outfit}").status_code == 200
        for _ in range(15):
            clock.advance(60)
            temp = player.call("GET", "/api/v1/characters/me/vitals").json()["vitals"]["body_temp"]
        return temp

    assert after_night("tee") + 0.3 < after_night("puffer")
