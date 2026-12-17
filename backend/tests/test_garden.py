"""Khu vườn: nhập hàng, mở luống, lớn khi offline, hái nhiều lứa, đột biến, dụng cụ, cân bằng."""
from __future__ import annotations

from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.models import Character, CharacterSkill, FarmPlot
from app.services import farming_service, garden_service
from app.services.environment import WeatherTimeline
from app.services.game_data import get_game_data
from app.services.garden_config import base_code
from app.services.inventory_service import add_item, bag_load, quantity_of
from tests.conftest import FakeClock, place
from tests.test_islands import make_player

API = "/api/v1"
DATA = get_game_data()
CFG = DATA.garden
RULES = CFG.mutations
S = DATA.home.tile_size


class Gardener:
    def __init__(self, client: TestClient, clock: FakeClock) -> None:
        self.client, self.clock = client, clock
        self.headers, self.cid, _ = make_player(client, "nguoi_lam_vuon")
        self.pos: dict = {}
        self.set(coins=500_000, level=15)

    def set(self, **kw) -> None:
        with self.client.session_factory() as db:
            ch = db.get(Character, self.cid)
            if "level" in kw:
                db.get(CharacterSkill, (self.cid, "farming")).level = kw.pop("level")
            for code, qty in kw.pop("items", {}).items():
                add_item(db, self.cid, code, qty)
            for k, v in kw.items():
                setattr(ch, k, v)
            db.commit()

    def stand(self, tx: float, ty: float) -> None:
        self.pos = {"x": (tx + 0.5) * S, "y": (ty + 0.5) * S}
        place(self.client, self.cid, "home", self.pos["x"], self.pos["y"])

    def at_stall(self) -> None:
        self.stand(CFG.stall.x, CFG.stall.y + 0.8)

    def post(self, path: str, **body) -> dict:
        self.clock.advance(1)
        return self.client.post(f"{API}{path}", headers=self.headers, json={**self.pos, **body}).json()

    def get(self, path: str) -> dict:
        return self.client.get(f"{API}{path}", headers=self.headers).json()

    def plot(self, tx: int = 25, ty: int = 16) -> FarmPlot | None:
        with self.client.session_factory() as db:
            return db.scalar(select(FarmPlot).where(FarmPlot.character_id == self.cid, FarmPlot.tile_x == tx, FarmPlot.tile_y == ty))

    def edit(self, tx: int = 25, ty: int = 16, **kw) -> None:
        with self.client.session_factory() as db:
            p = db.scalar(select(FarmPlot).where(FarmPlot.character_id == self.cid, FarmPlot.tile_x == tx, FarmPlot.tile_y == ty))
            for k, v in kw.items():
                setattr(p, k, v)
            db.commit()

    def grow(self, crop: str, tx: int = 25, ty: int = 16) -> dict:
        self.set(items={f"seed_{crop}": 1})
        self.stand(tx, ty + 0.9)
        self.post("/farm/till", tile_x=tx, tile_y=ty)
        res = self.post("/farm/plant", tile_x=tx, tile_y=ty, crop_id=crop)
        assert res["ok"], res
        return res["plot"]

    def view(self, tx: int = 25, ty: int = 16) -> dict:
        return next(p for p in self.get("/farm")["plots"] if (p["tile_x"], p["tile_y"]) == (tx, ty))


@pytest.fixture()
def g(client: TestClient, clock: FakeClock) -> Gardener:
    return Gardener(client, clock)


# ---------- Quầy ----------
def test_restock_is_shared_and_matches_chances() -> None:
    shelves = [garden_service.shelf_of(i) for i in range(4000)]
    assert shelves[7] == garden_service.shelf_of(7)
    for s in CFG.seeds:
        seen = [sh[f"seed_{s.crop}"] for sh in shelves if f"seed_{s.crop}" in sh]
        assert len(seen) / 4000 == pytest.approx(s.chance, abs=0.03)
        assert all(s.stock[0] <= n <= s.stock[1] for n in seen)
    # Hạt càng đắt càng hiếm gặp
    price = {c.id: c.seed_price for c in DATA.crops.crops}
    assert min(CFG.seeds, key=lambda s: s.chance).crop == max(price, key=price.get)


def test_buy_is_limited_by_stock_until_next_restock(g: Gardener) -> None:
    g.at_stall()
    item = next(i for i in g.get("/garden")["items"] if i["code"] == "seed_carrot")
    assert item["left"] == item["stock"] >= 8
    res = g.post("/garden/buy", item_code="seed_carrot", quantity=item["stock"])
    assert res["character"]["coins"] == 500_000 - 20 * item["stock"]
    assert next(i for i in res["garden"]["items"] if i["code"] == "seed_carrot")["left"] == 0
    assert g.post("/garden/buy", item_code="seed_carrot", quantity=1)["error_code"] == "OUT_OF_STOCK"
    g.clock.advance(CFG.restock_minutes * 60)
    assert g.post("/garden/buy", item_code="seed_carrot", quantity=1)["ok"]  # đợt mới lại có hàng
    assert g.post("/garden/buy", item_code="crop_carrot", quantity=1)["error_code"] == "OUT_OF_STOCK"


def test_stall_needs_you_there_and_skilled(g: Gardener, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(garden_service, "shelf_of", lambda _i: {"seed_candytree": 1})
    g.at_stall()
    g.set(level=3)
    assert g.post("/garden/buy", item_code="seed_candytree", quantity=1)["error_code"] == "SKILL_TOO_LOW"
    g.set(level=15, coins=10)
    assert g.post("/garden/buy", item_code="seed_candytree", quantity=1)["error_code"] == "NOT_ENOUGH_COINS"
    g.stand(20, 20)
    assert g.post("/garden/buy", item_code="seed_candytree", quantity=1)["error_code"] == "NOT_NEAR_SHOP"


def test_sell_at_stall(g: Gardener) -> None:
    g.set(coins=0, items={"crop_tomato": 3, "crop_tomato__gold": 1})
    g.at_stall()
    assert g.post("/garden/sell", items={"seed_carrot": 1})["error_code"] == "NOT_BUYING"
    assert g.post("/garden/sell", items={"crop_tomato": 4})["error_code"] == "NOT_ENOUGH_ITEMS"
    assert g.post("/garden/sell", items={"crop_tomato": 3, "crop_tomato__gold": 1})["character"]["coins"] >= 70 * 3 + 350


# ---------- Mở luống ----------
def test_expand_opens_beds_in_order(g: Gardener) -> None:
    bed = CFG.beds[0]
    g.stand(26, bed.row + 1)
    assert g.post("/farm/till", tile_x=26, tile_y=bed.row)["error_code"] == "BED_LOCKED"
    g.set(coins=sum(b.price for b in CFG.beds))
    for n in range(1, len(CFG.beds) + 1):
        assert g.post("/garden/expand")["beds"] == n
    last = g.post("/garden/expand")
    assert last["error_code"] == "MAX_BEDS"
    assert g.get("/characters/me")["character"]["coins"] == 0 and g.get("/farm")["beds"] == 3
    assert g.post("/farm/till", tile_x=26, tile_y=bed.row)["ok"]


def test_expand_checks_level_and_money(g: Gardener) -> None:
    g.stand(26, 15)
    g.set(level=1)
    assert g.post("/garden/expand")["error_code"] == "SKILL_TOO_LOW"
    g.set(level=15, coins=5)
    assert g.post("/garden/expand")["error_code"] == "NOT_ENOUGH_COINS" and g.get("/farm")["beds"] == 0


# ---------- Lớn khi offline, hái nhiều lứa ----------
def test_keeps_growing_offline_and_regrows(g: Gardener) -> None:
    crop = DATA.crops.crop_by_id()["blueberry"]
    g.grow("blueberry")
    g.post("/farm/water", tile_x=25, tile_y=16)
    g.clock.advance(crop.grow_minutes * 60 + 5)  # thoát game, không gọi gì tới server
    g.stand(25, 16.9)
    for left in (3, 2, 1, 0):
        assert g.view()["ready"] and g.view()["harvests_left"] == left + 1
        got = g.post("/farm/harvest", tile_x=25, tile_y=16)
        assert got["harvested"]["crop_id"] == "blueberry"
        if left:
            assert got["plot"]["state"] == "planted" and not got["plot"]["ready"]
            assert got["plot"]["progress"] == pytest.approx(1 - crop.regrow_minutes / crop.grow_minutes, abs=0.01)
            g.post("/farm/water", tile_x=25, tile_y=16)
            g.clock.advance(crop.regrow_minutes * 60 + 5)
            g.stand(25, 16.9)
    assert got["plot"]["state"] == "tilled"


# ---------- Đột biến ----------
class Sky:
    """Thời tiết luôn một kiểu."""

    def __init__(self, variant: str) -> None:
        self.real, self.variant = WeatherTimeline(DATA.environment), variant
        self.slot = self.real.slot

    def variant_at(self, _t: datetime) -> SimpleNamespace:
        return SimpleNamespace(id=self.variant)

    def __getattr__(self, name: str):
        return getattr(self.real, name)


def fresh(roll: int, now: datetime, **kw) -> FarmPlot:
    return FarmPlot(**{"crop_id": "tomato", "roll": roll, "mutated_at": now, "luck_mult": 1, "boost_mult": 1, **kw})


T0 = datetime(2026, 12, 1)


@pytest.mark.parametrize("variant,expected", [("rain", "dewy"), ("storm", "shocked"), ("starfall", "starry"), ("snow", "frosty"), ("clear", None)])
def test_weather_mutation_follows_the_sky(variant: str, expected: str | None) -> None:
    plots = [fresh(i, T0) for i in range(1, 1501)]
    for p in plots:
        garden_service.apply_weather(p, T0 + timedelta(hours=1), Sky(variant))
    got = {p.weather_mut for p in plots} - {None}
    assert got == ({expected} if expected else set())
    if expected:
        rate = sum(p.weather_mut == expected for p in plots) / len(plots)
        assert rate == pytest.approx(RULES.by_id()[expected].chance, abs=0.03)


def test_weather_mutation_same_result_however_often_it_is_checked() -> None:
    for roll in range(1, 200):
        once, often = fresh(roll, T0), fresh(roll, T0)
        garden_service.apply_weather(once, T0 + timedelta(hours=12), Sky("storm"))
        for m in range(7, 12 * 60 + 1, 7):
            garden_service.apply_weather(often, T0 + timedelta(minutes=m), Sky("storm"))
        garden_service.apply_weather(often, T0 + timedelta(hours=12), Sky("storm"))
        assert once.weather_mut == often.weather_mut


def test_vane_luck_stronger_replaces_weaker_and_rainbow_rain() -> None:
    until = T0 + timedelta(hours=1)
    base = sum(bool(_after(fresh(i, T0), until, "storm").weather_mut) for i in range(1, 1501))
    lucky = sum(bool(_after(fresh(i, T0, luck_until=until, luck_mult=3), until, "storm").weather_mut) for i in range(1, 1501))
    assert lucky > base * 2
    star = [_after(fresh(i, T0, weather_mut="starry"), T0 + timedelta(hours=20), "rain") for i in range(1, 100)]
    assert {p.weather_mut for p in star} == {"starry"}  # đột biến yếu không đè cái mạnh
    wet = [_after(fresh(i, T0), T0 + timedelta(hours=24), "sunshower") for i in range(1, 400)]
    assert any(p.color == "rainbow" for p in wet) and any(p.weather_mut == "dewy" for p in wet)


def _after(p: FarmPlot, until: datetime, variant: str) -> FarmPlot:
    garden_service.apply_weather(p, until, Sky(variant))
    return p


def test_long_absence_is_capped() -> None:
    calls = []
    sky = Sky("storm")
    sky.variant_at = lambda t: (calls.append(t), SimpleNamespace(id="clear"))[1]  # type: ignore[method-assign]
    garden_service.apply_weather(fresh(5, T0), T0 + timedelta(days=90), sky)
    assert len(calls) <= RULES.lookback_hours + 1


def test_color_odds_and_prices(monkeypatch: pytest.MonkeyPatch) -> None:
    import random

    monkeypatch.setattr(RULES, "enabled", True)
    monkeypatch.setattr(garden_service, "rng", random.Random(5))
    plots = [fresh(1, T0) for _ in range(40_000)]
    for p in plots:
        garden_service.new_plant(p, T0)
    for m in RULES.colors:
        assert sum(p.color == m.id for p in plots) / len(plots) == pytest.approx(m.chance, rel=0.25)
    assert DATA.items["crop_tomato__gold"].sell_price == 70 * 5
    assert DATA.items["crop_tomato__gold__starry"].sell_price == 70 * 12  # cộng dồn phần tăng, không nhân
    assert DATA.items["crop_tomato__gold__starry"].name == "Cà chua Vàng Ánh Sao"


def test_harvest_gives_the_mutated_item_and_hides_color_early(g: Gardener) -> None:
    g.grow("carrot")
    g.edit(color="rainbow", weather_mut="dewy")
    assert "color" not in g.view() and "rainbow" not in str(g.view()) and g.view()["weather_mut"] == "dewy"
    g.edit(growth_minutes=20)
    assert g.view()["color"] == "rainbow" and "roll" not in g.view()
    res = g.post("/farm/harvest", tile_x=25, tile_y=16)
    assert res["inventory"][0]["item_code"] == "crop_carrot__rainbow__dewy"
    assert res["harvested"]["mutations"] == ["rainbow", "dewy"] and res["harvested"]["value"] == res["harvested"]["amount"] * 698
    with g.client.session_factory() as db:
        assert quantity_of(db, g.cid, "crop_carrot__rainbow__dewy") == res["harvested"]["amount"]


def test_mutated_crops_share_bag_slots(g: Gardener) -> None:
    with g.client.session_factory() as db:
        add_item(db, g.cid, "crop_rice", 1)
        before = bag_load(db, g.cid).slots
        for color, weather in RULES.combos():
            add_item(db, g.cid, f"crop_rice{RULES.suffix(color, weather)}", 1)
        assert bag_load(db, g.cid).slots == before
    assert base_code("crop_rice__gold") == "crop_rice"


# ---------- Trái to dần ----------
def test_ripe_fruit_keeps_growing_up_to_its_own_limit(g: Gardener) -> None:
    size = CFG.size
    crop = DATA.crops.crop_by_id()["carrot"]
    g.grow("carrot")
    g.post("/farm/water", tile_x=25, tile_y=16)
    assert "scale" not in g.view()
    g.clock.advance(crop.grow_minutes * 60)
    seen = [g.view()["scale"]]
    assert seen[0] == pytest.approx(1, abs=0.15)  # gặp bão thì cây chín sớm vài phút nên đã to lên chút and g.view()["next_size"] == "big"
    wait = g.view()["next_size_minutes"]
    g.clock.advance(wait * 60 + 60)  # đúng lúc server báo thì lên bậc
    assert g.view()["size"] == "big" and g.view()["next_size"] == "giant"
    for _ in range(4):
        g.clock.advance(3600)
        seen.append(g.view()["scale"])
    assert seen == sorted(seen) and size.max_scale[0] <= seen[-1] <= size.max_scale[1]
    g.clock.advance(30 * 86400)
    assert g.view()["scale"] == seen[-1] and g.view()["next_size"] is None  # có giới hạn, để mãi cũng không to thêm
    g.stand(25, 16.9)
    res = g.post("/farm/harvest", tile_x=25, tile_y=16)
    assert res["harvested"]["size"] == "giant" and res["inventory"][0]["item_code"] == "crop_carrot__giant"
    assert res["harvested"]["value"] == res["harvested"]["amount"] * 90


def test_size_counts_from_the_moment_it_ripened_even_offline(g: Gardener) -> None:
    """Xem thường xuyên hay thoát game rồi quay lại thì trái vẫn to bằng nhau."""
    g.grow("carrot", 25)
    g.grow("carrot", 26)
    g.edit(26, roll=g.plot(25).roll)
    for _ in range(12):
        g.clock.advance(600)
        g.get("/farm")
    once = g.plot(25).ripe_minutes
    g.edit(26, growth_minutes=0, ripe_minutes=0, growth_updated_at=g.clock.now - timedelta(minutes=120), wet_until=g.clock.now + timedelta(hours=1))
    g.edit(25, growth_minutes=0, ripe_minutes=0, growth_updated_at=g.clock.now - timedelta(minutes=120), wet_until=g.clock.now + timedelta(hours=1))
    g.get("/farm")
    assert once > 0 and g.plot(25).ripe_minutes == pytest.approx(g.plot(26).ripe_minutes) and 90 < g.plot(25).ripe_minutes < 120


def test_regrown_fruit_starts_small_again(g: Gardener) -> None:
    g.grow("blueberry")
    g.edit(growth_minutes=60, ripe_minutes=5000)
    assert g.view()["size"] == "giant"
    assert g.post("/farm/harvest", tile_x=25, tile_y=16)["ok"] and g.plot().ripe_minutes == 0


def test_size_prices_names_and_waiting_is_not_always_better() -> None:
    items, tomato = DATA.items, DATA.items["crop_tomato"]
    assert items["crop_tomato__giant"].sell_price == 140 and items["crop_tomato__giant"].weight > tomato.weight
    assert items["crop_tomato__gold__starry__giant"].name == "Cà chua Khổng Lồ Vàng Ánh Sao"
    # Chờ trái bự lời hơn trên mỗi hạt, nhưng gieo lại liên tục vẫn lời hơn trên mỗi giờ
    giant = CFG.size.tiers[-1]
    for c in DATA.crops.crops:
        cycle = c.regrow_minutes or c.grow_minutes
        wait = (giant.from_ - 1) / (CFG.size.max_scale[1] - 1) * CFG.size.full_minutes(c.grow_minutes)
        assert giant.price / (cycle + wait) < 1 / cycle, c.name


# ---------- Dụng cụ ----------
def test_fertilizer_and_gold_spray(g: Gardener, monkeypatch: pytest.MonkeyPatch) -> None:
    g.grow("pumpkin")
    g.set(items={"gear_fertilizer": 5, "gear_gold_spray": 3})
    res = g.post("/garden/use", tile_x=25, tile_y=16, gear="fertilizer")
    assert res["plots"][0]["progress"] == pytest.approx(0.3, abs=0.01) and res["inventory"][0]["quantity"] == 4
    monkeypatch.setattr(garden_service.rng, "random", lambda: 0.99, raising=False)
    assert "chưa được" in g.post("/garden/use", tile_x=25, tile_y=16, gear="gold_spray")["message"]
    monkeypatch.setattr(garden_service.rng, "random", lambda: 0.0, raising=False)
    assert "hóa Vàng" in g.post("/garden/use", tile_x=25, tile_y=16, gear="gold_spray")["message"]
    for _ in range(3):
        g.post("/garden/use", tile_x=25, tile_y=16, gear="fertilizer")
    assert g.view()["ready"] and g.view()["color"] == "gold"
    assert g.post("/garden/use", tile_x=25, tile_y=16, gear="fertilizer")["error_code"] == "ALREADY_RIPE"
    assert g.post("/garden/use", tile_x=25, tile_y=16, gear="gold_spray")["error_code"] == "ALREADY_MUTATED"
    assert g.post("/garden/use", tile_x=26, tile_y=16, gear="fertilizer")["error_code"] == "NOTHING_PLANTED"
    with g.client.session_factory() as db:  # bị từ chối thì không mất dụng cụ
        assert (quantity_of(db, g.cid, "gear_fertilizer"), quantity_of(db, g.cid, "gear_gold_spray")) == (1, 1)


def test_sprinkler_waters_and_speeds_up_its_area(g: Gardener, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(garden_service, "weather_speed", lambda *_a: 1.0)
    monkeypatch.setattr(WeatherTimeline, "weather_at", lambda *_a: "sunny")
    g.grow("pumpkin", 26)
    g.grow("pumpkin", 29)
    g.set(items={"gear_sprinkler": 2})
    g.stand(26, 16.9)
    res = g.post("/garden/use", tile_x=25, tile_y=16, gear="sprinkler")
    assert [p["tile_x"] for p in res["plots"]] == [26] and res["devices"][0]["gear"] == "sprinkler"
    assert res["plots"][0]["wet"] and res["plots"][0]["boosted"]
    assert g.post("/garden/use", tile_x=25, tile_y=16, gear="sprinkler")["error_code"] == "DEVICE_BUSY"
    g.grow("pumpkin", 25)  # gieo sau vẫn được hưởng
    g.clock.advance(60 * 60)
    near, late, far = g.view(26), g.view(25), g.view(29)
    assert near["progress"] == pytest.approx(60 * 1.3 / 240, abs=0.01) == pytest.approx(late["progress"], abs=0.01)
    assert far["progress"] < near["progress"] / 2  # ngoài tầm: đất khô
    g.clock.advance(2 * 3600)
    assert g.get("/farm")["devices"] == [] and not g.view(26)["boosted"]
    g.stand(26, 16.9)
    assert g.post("/garden/use", tile_x=25, tile_y=16, gear="sprinkler")["ok"]  # hết giờ thì đặt lại được


def test_gear_needs_reach_and_stock(g: Gardener) -> None:
    g.grow("carrot")
    assert g.post("/garden/use", tile_x=25, tile_y=16, gear="fertilizer")["error_code"] == "NOT_ENOUGH_ITEMS"
    assert g.view()["progress"] < 0.05  # thiếu đồ thì cây không được lớn ké
    assert g.post("/garden/use", tile_x=35, tile_y=16, gear="fertilizer")["error_code"] == "TOO_FAR"
    assert g.post("/garden/use", tile_x=25, tile_y=16, gear="khong_co")["error_code"] == "UNKNOWN_ITEM"


# ---------- Cân bằng ----------
def test_rare_crops_pay_more_but_stock_keeps_them_in_check() -> None:
    rows = {}
    per_day = 24 * 60 / CFG.restock_minutes
    for s in CFG.seeds:
        c = DATA.crops.crop_by_id()[s.crop]
        hours = (c.grow_minutes + (c.harvests - 1) * c.regrow_minutes) / 60
        profit = c.harvests * sum(c.yield_) / 2 * c.sell_price - c.seed_price
        rows[s.crop] = (profit / hours, per_day * s.chance * sum(s.stock) / 2)
    assert all(rate > 0 for rate, _ in rows.values())
    # Cây vô hạn hạt không được lời hơn hẳn cây cũ
    plenty = [r for r, n in rows.values() if n > 100]
    assert max(plenty) < 160
    # Cây siêu lời thì mỗi ngày chỉ có vài hạt
    assert all(n < 8 for r, n in rows.values() if r > 500)
    # Đột biến trung bình chỉ thêm khoảng vài chục phần trăm
    extra = sum(m.chance * (m.mult - 1) for m in RULES.colors)
    assert 0.05 < extra < 0.25
    assert farming_service.stage_index(0, DATA.crops.crop_by_id()["candytree"]) == 0
