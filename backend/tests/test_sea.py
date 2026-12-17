"""Giai đoạn 8A: Đầm Sương Lam, Cảng Hải Đăng, thuê thuyền, ra khơi, bão, say sóng, lưu vị trí."""
from __future__ import annotations

import json
import math
from collections.abc import Callable
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.models import Boat, BoatTrip, Character, CharacterRod, CharacterSkill, CharacterVitals, CurrencyTransaction, Quest, SpotStock
from app.services import fishing_service as fs
from app.services import sea_service, vitals_service, zone_service
from app.services import vitals_sim as sim
from app.services.environment import WeatherTimeline
from app.services.game_data import get_game_data
from app.services.inventory_service import add_item, quantity_of
from app.services.npc_service import epoch_seconds, npc_position
from app.websocket.hub import hub
from tests.conftest import FakeClock, place
from tests.test_gameplay_api import LAKE_SHORE, cast_at, play_well
from tests.test_islands import _recv_until
from tests.test_shopping import Player
from tests.test_vitals import MILD, run

API = "/api/v1"
DATA = get_game_data()
NEW_MAPS = [m.map_id for m in DATA.zone_maps]
STATES = {s.id: s for s in DATA.sea.weather.states}


class Sailor(Player):
    """Người chơi đứng ở Bến Thuê Thuyền, đủ xu, giun và thể lực."""

    def __init__(self, client: TestClient, clock: FakeClock, name: str = "thuyentruong") -> None:
        super().__init__(client, name)
        self.clock = clock
        self.dock()
        self.setup(coins=5000, bait=20)

    def dock(self) -> None:
        x, y = DATA.maps["harbor"].building_door(DATA.sea.boat_house)
        self.stand("harbor", x, y + 14)

    def stand(self, map_id: str, x: float, y: float) -> None:
        self.pos = {"x": x, "y": y}
        place(self.client, self.id, map_id, x, y)

    def setup(self, coins: int | None = None, level: int | None = None, rod: int | None = None, bait: int = 0,
              stamina: float | None = None) -> None:
        with self.client.session_factory() as db:
            c = db.get(Character, self.id)
            c.coins = c.coins if coins is None else coins
            if level:
                db.get(CharacterSkill, (self.id, "fishing")).level = level
            if rod:
                db.merge(CharacterRod(character_id=self.id, rod_level=rod, durability=50))
                c.rod_level = rod
            if bait:
                add_item(db, self.id, "bait_worm", bait)
            if stamina is not None:
                row = db.get(CharacterVitals, self.id) or CharacterVitals(character_id=self.id)
                row.stamina, row.last_tick_at = stamina, self.clock.now
                db.merge(row)
            db.commit()

    def post(self, path: str, body: dict | None = None, wait: float = 2):
        self.clock.advance(wait)
        return self.call("POST", f"{API}{path}", body if body is not None else self.pos)

    def sail(self, zone: str = "sea_shore", boat: str = "rowboat", ice: str = "none"):
        res = self.post("/sea/trips", {**self.pos, "zone": zone, "boat": boat, "ice_box": ice})
        if res.status_code == 200:
            ch = res.json()["character"]
            self.pos = {"x": ch["x"], "y": ch["y"]}
        return res

    def me(self) -> dict:
        return self.call("GET", f"{API}/characters/me").json()["character"]

    def trip(self) -> BoatTrip | None:
        with self.client.session_factory() as db:
            return db.scalar(select(BoatTrip).where(BoatTrip.character_id == self.id).order_by(BoatTrip.id.desc()).limit(1))

    def log(self, reason: str) -> list[int]:
        with self.client.session_factory() as db:
            return list(db.scalars(select(CurrencyTransaction.delta).where(
                CurrencyTransaction.character_id == self.id, CurrencyTransaction.reason == reason)))


@pytest.fixture()
def weather(monkeypatch: pytest.MonkeyPatch) -> Callable[..., None]:
    """Đặt trạng thái biển: lặng mặc định, hoặc đổi từ lúc `at`."""
    def put(state: str = "calm", at: datetime | None = None, then: str = "storm", until: datetime | None = None) -> None:
        def state_at(t: datetime):
            return STATES[then if at and t >= at and (until is None or t < until) else state]

        monkeypatch.setattr(sea_service, "state_at", state_at)
    put()
    return put


@pytest.fixture()
def sailor(client: TestClient, clock: FakeClock, weather: Callable) -> Sailor:
    return Sailor(client, clock)


# ---------- Bản đồ ----------
@pytest.mark.parametrize("map_id", NEW_MAPS)
def test_every_place_is_reachable(map_id: str) -> None:
    world = DATA.maps[map_id]
    walk = {(x, y) for y in range(world.height) for x in range(world.width) if world.tiles[world.rows[y][x]].walkable}
    start = (int(world.arrival.x // 32), int(world.arrival.y // 32))
    seen, todo = {start}, [start]
    while todo:
        x, y = todo.pop()
        for n in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if n in walk and n not in seen:
                seen.add(n)
                todo.append(n)
    assert walk == seen  # không có ô nào đứng được mà bị nhốt
    for b in world.buildings:
        assert (int(b["x"] + b["w"] / 2), b["y"] + b["h"]) in seen, b["name"]
    # Đứng quanh mỗi điểm câu quăng tới được bằng cần tre (3 ô)
    for spot in (s for s in DATA.zones.fishing_spots if s.map == map_id):
        assert any(math.hypot(x - spot.x, y - spot.y) <= spot.radius + 2.5 for x, y in seen), spot.id


def test_marsh_water_rules() -> None:
    marsh = DATA.maps["marsh"]
    assert {marsh.tiles[c].walkable for c in "dqeB"} == {False}  # nước đục, lau sậy, thân nhà
    assert all(marsh.tiles[c].walkable and marsh.tiles[c].speed < 1 and marsh.tiles[c].soak for c in "sl")
    assert {DATA.fishing_location(marsh, c) for c in "dsle"} | {DATA.fishing_location(marsh, "q")} == {
        "marsh_deep", "marsh_reed", "marsh_lotus", "marsh_pier"}
    # Mỗi địa điểm câu đều có cá lúc nửa đêm lẫn giữa trưa
    for loc in {v for m in DATA.zone_maps for v in m.fish_locations.values()}:
        for hour in (1, 12):
            assert fs.fish_probabilities(DATA.fish, loc, hour, "sunny", 3), (loc, hour)


def test_old_sea_and_lake_fish_unchanged() -> None:
    assert fs.location_at(DATA.home, DATA.fish, 10, 10) == "sea" and DATA.fishing_location(DATA.world, "w") == "lake"
    assert not any(f.id in {"hai_long", "rong_suong", "ngu_xanh"} for f in DATA.fish.fish if {"sea", "lake"} & set(f.locations))


# ---------- Vé ----------
@pytest.mark.parametrize(("line", "start", "to", "price"), [("marsh_ferry", "hub", "marsh", 25), ("harbor_bus", "hub", "harbor", 20),
                                                            ("harbor_train", "city", "harbor", 30)])
def test_tickets_to_new_zones(sailor: Sailor, line: str, start: str, to: str, price: int) -> None:
    door = DATA.maps[start].building_door(DATA.travel.station(start).building)
    sailor.stand(start, door[0], door[1] + 14)
    sailor.setup(coins=price)
    ticket = sailor.post("/transport/tickets", {**sailor.pos, "line": line}).json()["ticket"]
    res = sailor.post("/transport/ride", {**sailor.pos, "ticket_id": ticket["id"]}).json()
    assert res["map_id"] == to and sailor.coins() == 0 and sailor.log("travel_ticket") == [-price]
    # Hết sạch tiền vẫn về được làng; tuyến không ghé trạm này thì không mua được
    sailor.pos = {"x": res["character"]["x"], "y": res["character"]["y"]}
    assert sailor.post("/transport/tickets", {**sailor.pos, "line": "bus"}).json()["error_code"] == "WRONG_STATION"
    home = "marsh_ferry" if to == "marsh" else "harbor_bus"
    assert sailor.post("/transport/tickets", {**sailor.pos, "line": home}).json()["ticket"]["price"] == 0


# ---------- Ra khơi: điều kiện và chi phí ----------
def test_trip_charges_coins_and_stamina(sailor: Sailor) -> None:
    before = sailor.me()["vitals"]["stamina"]
    res = sailor.sail(ice="small").json()
    zone, boat = DATA.zones.get("sea_shore"), DATA.sea.boat("rowboat")
    assert (res["map_id"], res["character"]["map_id"]) == ("sea_shore", "sea_shore")
    assert sailor.coins() == 5000 - boat.rent - 20
    assert sailor.log("boat_rent") == [-boat.rent] and sailor.log("ice_box") == [-20]
    assert res["character"]["vitals"]["stamina"] == pytest.approx(before - zone.stamina, abs=0.5)
    trip = sailor.trip()
    assert trip.ends_at - trip.started_at == timedelta(minutes=zone.minutes) and trip.rented and trip.cost == boat.rent + 20
    # Thuyền của mình: chỉ trả tiền dầu
    assert sailor.post("/sea/trip/return", {}).json()["character"]["map_id"] == "harbor"
    sailor.dock()
    sailor.setup(level=3, coins=8000 + 30)
    assert sailor.post("/sea/boats/motorboat/buy").status_code == 200
    assert sailor.post("/sea/boats/motorboat/buy").json()["error_code"] == "BOAT_OWNED"
    assert sailor.sail(boat="motorboat").status_code == 200
    assert sailor.coins() == 0 and sailor.log("boat_buy") == [-8000] and sailor.log("boat_fuel") == [-30]


def test_refusals_take_nothing(sailor: Sailor) -> None:
    sailor.setup(coins=49)
    assert sailor.sail().json()["error_code"] == "NOT_ENOUGH_COINS"
    sailor.setup(coins=1000, stamina=5)
    assert sailor.sail().json()["error_code"] == "TOO_TIRED"
    sailor.setup(stamina=100)
    assert sailor.sail(boat="motorboat").json()["error_code"] == "SKILL_TOO_LOW"
    with sailor.client.session_factory() as db:
        db.get(Character, sailor.id).bag_level = 3
        add_item(db, sailor.id, "crop_pumpkin", 10)  # 30 kg
        db.commit()
    assert sailor.sail(ice="small").json()["error_code"] == "TOO_HEAVY"
    sailor.stand("harbor", *(DATA.maps["harbor"].arrival.x, DATA.maps["harbor"].arrival.y))
    assert sailor.sail().json()["error_code"] == "NOT_AT_PIER"
    sailor.stand("hub", 1040, 688)
    assert sailor.sail().json()["error_code"] == "WRONG_MAP"
    assert sailor.coins() == 1000 and sailor.trip() is None and not sailor.log("boat_rent")


def test_locked_zone_is_refused(sailor: Sailor) -> None:
    assert sailor.sail("sea_bay").json()["error_code"] == "ZONE_LOCKED"
    assert sailor.sail("marsh").json()["error_code"] == "UNKNOWN_ZONE"
    assert sailor.post("/sea/zones/sea_bay/unlock").json()["error_code"] == "SKILL_TOO_LOW"
    sailor.setup(level=6, coins=3000)
    assert sailor.post("/sea/zones/sea_bay/unlock").status_code == 200
    assert sailor.post("/sea/zones/sea_bay/unlock").json()["error_code"] == "ZONE_UNLOCKED"
    assert sailor.coins() == 2700 and sailor.log("zone_unlock") == [-300]
    assert {z["id"]: z["unlocked"] for z in sailor.call("GET", f"{API}/zones").json()["zones"]} == {
        "marsh": True, "harbor": True, "sea_shore": True, "sea_bay": True, "sea_mist": False, "sea_deep": False}
    # Biển sâu: có giấy phép rồi vẫn cần đúng loại cần và thuyền đủ lớn
    assert sailor.post("/sea/zones/sea_deep/unlock").status_code == 200
    assert sailor.sail("sea_deep", "motorboat").json()["error_code"] == "ROD_TOO_WEAK"
    sailor.setup(rod=3)
    assert sailor.sail("sea_deep", "rowboat").json()["error_code"] == "BOAT_TOO_SMALL"
    assert sailor.sail("sea_deep", "motorboat").status_code == 200


# ---------- Bão ----------
def test_storm_blocks_departure(sailor: Sailor, clock: FakeClock, weather: Callable) -> None:
    weather("storm")
    assert sailor.sail().json()["error_code"] == "STORM"
    weather("rough")
    assert sailor.sail().json()["error_code"] == "WAVES_TOO_HIGH"  # thuyền thúng không chịu nổi sóng lớn
    sailor.setup(level=3)
    assert sailor.coins() == 5000 and sailor.trip() is None
    # Bão tới trong vài phút nữa cũng không cho đi, và bảng dự báo có ghi
    soon = next_slot(clock.now)
    clock.now = soon - timedelta(minutes=2)
    weather("calm", soon)
    sailor.dock()
    assert sailor.sail().json()["error_code"] == "STORM"
    board = sailor.call("GET", f"{API}/sea/weather").json()["forecast"]
    assert [f["can_sail"] for f in board[:2]] == [True, False] and board[1]["from"] == soon.isoformat() + "Z"
    weather("rough")
    assert sailor.sail(boat="motorboat").status_code == 200


def next_slot(now: datetime) -> datetime:
    """Đầu khung giờ kế tiếp, cách ít nhất 10 phút để đồng hồ của test không bao giờ phải lùi lại."""
    return WeatherTimeline(DATA.environment).next_change(now + timedelta(minutes=10))


def test_storm_at_sea_warns_then_tows_home_without_loss(sailor: Sailor, clock: FakeClock, weather: Callable) -> None:
    storm = next_slot(clock.now)
    clock.now = storm - timedelta(minutes=5)
    weather("calm", storm)
    sailor.dock()
    sailed = sailor.sail(ice="small").json()
    assert "trip" in sailed, sailed
    trip = sailed["trip"]
    assert trip["storm_at"] == storm.isoformat() + "Z" and trip["tow_at"] is None
    with sailor.client.session_factory() as db:
        db.get(BoatTrip, trip["id"]).hold = {"fish_nuc_song": 3}
        db.commit()
    bag = {i["item_code"]: i["quantity"] for i in sailor.call("GET", f"{API}/inventory").json()["items"]}
    coins = sailor.coins()
    # Bão ập tới: còn thời gian quay về nhưng không câu được nữa
    clock.now = storm + timedelta(seconds=10)
    sailor.post("/sea/trip/anchor", {**sailor.pos, "down": True})
    assert sailor.post("/fishing/cast", cast_at(sailor.pos)).json()["error_code"] == "STORM"
    assert sailor.call("GET", f"{API}/sea/trip").json()["trip"]["tow_at"]
    clock.now = storm + timedelta(seconds=DATA.sea.weather.storm_grace_seconds + 1)
    me = sailor.me()
    assert (me["map_id"], me["x"], me["y"]) == ("harbor", DATA.sea.return_point.x, DATA.sea.return_point.y)
    assert sailor.trip().status == "storm" and sailor.trip().hold == {"fish_nuc_song": 3}
    assert {i["item_code"]: i["quantity"] for i in sailor.call("GET", f"{API}/inventory").json()["items"]} == bag
    assert sailor.coins() == coins
    sailor.pos = {"x": me["x"], "y": me["y"]}
    assert sailor.post("/sea/hold/claim", {**sailor.pos, "how": "bag"}).json()["inventory"] == [{"item_code": "fish_nuc_song", "quantity": 3}]


def test_time_up_and_one_trip_at_a_time(sailor: Sailor, clock: FakeClock) -> None:
    assert sailor.sail().status_code == 200
    with sailor.client.session_factory() as db:
        assert db.scalar(select(func.count()).select_from(BoatTrip)) == 1
    clock.advance(DATA.zones.get("sea_shore").minutes * 60 - 5)
    assert sailor.me()["map_id"] == "sea_shore"
    clock.advance(6)
    assert sailor.me()["map_id"] == "harbor" and sailor.trip().status == "time_up"
    assert sailor.post("/sea/trip/return", {}).json()["error_code"] == "NOT_AT_SEA"


# ---------- Câu trên biển ----------
def catch(sailor: Sailor, fish: str, monkeypatch: pytest.MonkeyPatch, **kw) -> dict:
    monkeypatch.setattr(fs, "roll_treasure", lambda *a: None)
    monkeypatch.setattr(fs, "fish_probabilities", lambda *a: {fish: 1.0})
    monkeypatch.setattr(fs, "weight_of", lambda f, _length: DATA.carry.weights_kg[f"fish_{f.id}"])
    body = sailor.post("/fishing/cast", cast_at(sailor.pos, power=0.1, **kw), wait=5).json()
    assert body.get("landed"), body
    toggles, ticks = play_well(body["minigame"])
    res = sailor.post("/fishing/reel", {"session_id": body["session_id"], "toggles": toggles}, wait=body["bite_in_seconds"] + ticks / 60 + 1).json()
    return {**body, **res}


def test_anchor_then_fish_into_ice_box(sailor: Sailor, monkeypatch: pytest.MonkeyPatch) -> None:
    sailor.sail(ice="small")
    assert sailor.post("/fishing/cast", cast_at(sailor.pos)).json()["error_code"] == "NOT_ANCHORED"
    spot = next(s for s in DATA.zones.fishing_spots if s.map == "sea_shore")
    sailor.stand("sea_shore", *DATA.maps["sea_shore"].tile_center(int(spot.x), int(spot.y)))
    assert sailor.post("/sea/trip/anchor", {**sailor.pos, "down": True}).json()["trip"]["anchor"] == sailor.pos
    got = catch(sailor, "thu_may", monkeypatch)  # 1,5 kg
    assert got["caught"], got
    assert got["school"] == spot.id and got["location"] == "sea_shore" and got["inventory"] == []
    assert got["hold"]["items"][0]["item_code"] == "fish_thu_may" and got["hold"]["weight"] == 1.5
    with sailor.client.session_factory() as db:
        assert db.get(SpotStock, (sailor.id, spot.id)).stock == spot.stock - 1
        db.get(BoatTrip, sailor.trip().id).hold = {"fish_thu_may": 10}  # thùng 15 kg đã đầy
        db.commit()
    assert catch(sailor, "thu_may", monkeypatch)["inventory"] == [{"item_code": "fish_thu_may", "quantity": 1}]
    # Về bến: bán cả thùng ngay tại cảng, có ghi sổ; chưa nhận hết cá thì chưa đi chuyến mới được
    assert sailor.post("/sea/trip/return", {}).status_code == 200
    sailor.dock()
    assert sailor.sail().json()["error_code"] == "HOLD_WAITING"
    before = sailor.coins()
    sold = sailor.post("/sea/hold/claim", {**sailor.pos, "how": "sell"}).json()
    assert sold["hold"] is None and sailor.coins() == before + sailor.log("shop_sell")[0] and 440 <= sailor.log("shop_sell")[0] <= 480
    assert sailor.post("/sea/hold/claim", {**sailor.pos, "how": "sell"}).json()["error_code"] == "HOLD_EMPTY"


def test_send_catch_home(sailor: Sailor) -> None:
    sailor.sail(ice="large")
    with sailor.client.session_factory() as db:
        db.get(BoatTrip, sailor.trip().id).hold = {"fish_nuc_song": 5}
        db.commit()
    sailor.post("/sea/trip/return", {})
    sailor.dock()
    before = sailor.coins()
    assert sailor.post("/sea/hold/claim", {**sailor.pos, "how": "home"}).status_code == 200
    stored = [i for c in sailor.call("GET", f"{API}/storage").json()["storage"]["containers"] for i in c["items"]]
    assert {"item_code": "fish_nuc_song", "quantity": 5} in stored
    assert sailor.log("delivery_fee") == [sailor.coins() - before] and sailor.coins() < before


def test_spot_runs_dry_and_refills(client: TestClient, clock: FakeClock) -> None:
    p = Player(client, "hetca")
    spot = DATA.zones.fishing_spots[0]
    with client.session_factory() as db:
        for _ in range(spot.stock + 2):
            zone_service.take_from_spot(db, p.id, spot, clock.now)
            db.flush()
        assert zone_service.spot_stock(db, p.id, spot, clock.now) == 0
        later = clock.now + timedelta(minutes=spot.regen_minutes * 2.5)
        assert zone_service.spot_stock(db, p.id, spot, later) == 2
        zone_service.take_from_spot(db, p.id, spot, later)
        # Nửa nhịp lẻ vẫn được tính: thêm nửa nhịp nữa là có thêm một con
        assert zone_service.spot_stock(db, p.id, spot, later + timedelta(minutes=spot.regen_minutes * 0.5)) == 2
        assert zone_service.spot_stock(db, p.id, spot, later + timedelta(days=1)) == spot.stock


# ---------- Sương mù ----------
def test_fog_shrinks_minigame_only_in_foggy_zones(sailor: Sailor, clock: FakeClock, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(zone_service, "fog_at", lambda map_id, _now: 0.6 if map_id == "marsh" else 0)
    monkeypatch.setattr(fs, "roll_treasure", lambda *a: None)
    monkeypatch.setattr(fs, "fish_probabilities", lambda *a: {"bong_sua": 1.0})
    sailor.stand("marsh", *DATA.maps["marsh"].tile_center(20, 22))
    foggy = sailor.post("/fishing/cast", cast_at(sailor.pos), wait=5).json()
    sailor.stand("hub", **LAKE_SHORE)
    clear = sailor.post("/fishing/cast", cast_at(sailor.pos), wait=5).json()
    assert foggy["landed"] and clear["landed"]
    assert foggy["minigame"]["zone_size"] == pytest.approx(clear["minigame"]["zone_size"] * DATA.zones.fog_zone_mult, abs=1e-4)


def test_fog_hours(clock: FakeClock) -> None:
    offset = DATA.environment.clock.utc_offset_hours
    day = datetime(2026, 6, 1) - timedelta(hours=offset)
    sunny = next(day + timedelta(days=i) for i in range(400)
                 if all(WeatherTimeline(DATA.environment).variant_at(day + timedelta(days=i, hours=h)).id != "fog" for h in range(24)))
    assert [zone_service.fog_at("marsh", sunny + timedelta(hours=h)) > 0 for h in (6, 12, 21)] == [True, False, True]
    assert zone_service.fog_at("hub", sunny + timedelta(hours=6)) == 0


# ---------- Ướt, lạnh, say sóng ----------
SEA_EXP = sim.Exposure("outdoor", "sea_deep", soak=22, sway=4)


def test_sea_makes_you_wet_and_cold_but_gear_helps() -> None:
    bare = run(sim.State(), 10, MILD, SEA_EXP)
    land = run(sim.State(), 10, MILD)
    ready = run(sim.State(), 10, MILD, SEA_EXP, sim.Gear(insulation=14, waterproof=80))
    assert land.wetness == 0 < ready.wetness < bare.wetness
    assert bare.body_temp < ready.body_temp <= 37.01 and bare.body_temp < land.body_temp


def test_exposure_follows_boat_and_waves(sailor: Sailor, clock: FakeClock, weather: Callable) -> None:
    sailor.setup(level=3)
    sailor.sail(boat="motorboat")
    with sailor.client.session_factory() as db:
        c, row = db.get(Character, sailor.id), db.get(CharacterVitals, sailor.id)
        calm = vitals_service.exposure_of(c, row, clock.now)
        weather("rough")
        rough = vitals_service.exposure_of(c, row, clock.now)
    assert calm.zone == "sea_shore" and calm.place == "outdoor" and 0 < calm.soak < rough.soak and calm.sway < rough.sway


def test_wading_gets_wet(sailor: Sailor, clock: FakeClock) -> None:
    marsh = DATA.maps["marsh"]
    y, x = next((y, row.index("l")) for y, row in enumerate(marsh.rows) if "l" in row)
    sailor.stand("marsh", *marsh.tile_center(x, y))
    sailor.me()
    clock.advance(40)
    assert sailor.me()["vitals"]["wetness"] > 15


def test_seasick_drains_stamina_and_pill_cures(sailor: Sailor, clock: FakeClock) -> None:
    limit = DATA.sea.seasick.sick_above
    sick, fine = run(sim.State(stamina=60, seasick=limit), 2, exp=SEA_EXP), run(sim.State(stamina=60), 2, exp=SEA_EXP)
    assert sick.stamina < 60 < fine.stamina and not sick.fainted
    assert run(sim.State(seasick=100), 6).seasick == 0  # lên bờ là hết
    sailor.sail()
    with sailor.client.session_factory() as db:
        db.get(CharacterVitals, sailor.id).seasick = 90
        add_item(db, sailor.id, "med_seasick_pill", 1)
        db.commit()
    clock.advance(1)
    vitals = sailor.me()["vitals"]
    assert vitals["seasick_now"] and "seasick" in {w["id"] for w in vitals["warnings"]}
    assert sailor.post("/characters/me/medicine", {"item_code": "med_seasick_pill"}).json()["effective"]
    clock.advance(60)
    after = sailor.me()["vitals"]
    assert after["seasick"] == 0 and not after["seasick_now"]


def test_fainting_at_sea_returns_to_harbor_with_catch(sailor: Sailor, clock: FakeClock) -> None:
    sailor.sail(ice="small")
    with sailor.client.session_factory() as db:
        db.get(BoatTrip, sailor.trip().id).hold = {"fish_nuc_song": 2}
        row = db.get(CharacterVitals, sailor.id)
        row.health = 0.01
        db.add(_pneumonia(sailor.id, clock.now))
        db.commit()
    clock.advance(60)
    me = sailor.me()
    assert me["map_id"] == "harbor" and sailor.trip().status == "fainted" and sailor.trip().hold == {"fish_nuc_song": 2}


def _pneumonia(character_id: int, now: datetime):
    from app.models import StatusEffect

    return StatusEffect(character_id=character_id, category="illness", kind="pneumonia", severity=90, progress_minutes=5, started_at=now)


# ---------- Vào lại, realtime ----------
def test_position_restored_at_sea_and_in_marsh(sailor: Sailor, clock: FakeClock) -> None:
    sailor.sail()
    start = dict(sailor.pos)
    clock.advance(2)
    sailor.call("PUT", f"{API}/characters/me/position", {"x": start["x"] + 60, "y": start["y"] - 30, "teleport_ready_at": None})
    login = sailor.client.post(f"{API}/auth/login", json={"username": "thuyentruong", "password": "matkhau123"}).json()
    sailor.headers = {"Authorization": f"Bearer {login['access_token']}"}
    me = sailor.me()
    assert (me["map_id"], me["x"], me["y"]) == ("sea_shore", start["x"] + 60, start["y"] - 30)
    assert sailor.call("GET", f"{API}/sea/trip").json()["trip"]["zone"] == "sea_shore"
    # Thoát game tới khi hết chuyến: vào lại thì đứng ở cảng
    clock.advance(3600)
    me = sailor.me()
    assert (me["map_id"], me["x"]) == ("harbor", DATA.sea.return_point.x)
    sailor.stand("marsh", *DATA.maps["marsh"].tile_center(8, 25))
    me = sailor.me()
    assert (me["map_id"], me["x"], me["y"]) == ("marsh", sailor.pos["x"], sailor.pos["y"])
    # Bản đồ đổi làm chỗ cũ thành nước sâu: đứng lại ở bến của đầm chứ không về tận nhà
    sailor.stand("marsh", *DATA.maps["marsh"].tile_center(24, 18))
    assert sailor.me()["map_id"] == "marsh"


def test_others_see_the_boat_and_tow_is_pushed(client: TestClient, clock: FakeClock, weather: Callable,
                                               monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(hub, "session_factory", client.session_factory)
    a, b = Sailor(client, clock, "lai_tau_a"), Sailor(client, clock, "lai_tau_b")
    with client.websocket_connect("/ws") as wa, client.websocket_connect("/ws") as wb:
        for ws, who in ((wa, a), (wb, b)):
            ws.send_text(json.dumps({"type": "auth", "token": who.token}))
            assert _recv_until(ws, "welcome")["room"] == "harbor"
        client.portal.call(hub.tick)
        assert hub.peers[a.id].visible == {b.id} and hub.peers[b.id].public()["b"] is None  # trên bến thấy nhau
        assert a.sail().status_code == 200
        assert _recv_until(wa, "room")["room_name"] == "Ven Bờ Hải Đăng"
        client.portal.call(hub.tick)
        assert hub.peers[b.id].visible == set()
        assert b.sail().status_code == 200
        client.portal.call(hub.tick)
        seen = next(p for _ in range(20) if (m := _recv_until(wb, "snapshot")) for p in m["players"] if p["b"])
        assert seen["id"] == a.id and seen["b"] == "rowboat"
        assert a.post("/teleport", {"to": "home"}).json()["error_code"] == "ON_TRIP"
        # Người chơi ngồi yên không bấm gì: nhịp sức khỏe của server vẫn đưa về khi hết giờ
        clock.advance(3600)
        hub._settle_vitals(a.id)
        assert _recv_until(wa, "trip_ended")["reason"] == "time_up"
        assert hub.peers[a.id].map_id == "harbor" and hub.peers[a.id].boat is None


# ---------- NPC và tiệm ----------
def test_old_fisherman_gives_quests_in_the_marsh(sailor: Sailor, clock: FakeClock, weather: Callable) -> None:
    npc = DATA.npcs.by_id()["lao_ngu"]
    assert npc.map == "marsh" and npc.tips
    mine = [q for q in sailor.call("GET", f"{API}/quests").json()["quests"] if q["npc_id"] == "lao_ngu"]
    assert len(mine) == DATA.quests.settings.per_npc_per_day and {q["npc_map"] for q in mine} == {"marsh"}
    sailor.stand("hub", 1040, 688)
    assert sailor.post(f"/quests/{mine[0]['id']}/accept").json()["error_code"] == "WRONG_MAP"
    clock.advance(2)
    x, y, _ = npc_position(npc, epoch_seconds(clock.now), 32)
    sailor.stand("marsh", round(x), round(y))
    trip_quest = next((q["id"] for q in mine if q["quest_id"] == "dam_ra_khoi"), mine[0]["id"])  # hôm nay chưa giao thì đổi một việc thành nó
    with sailor.client.session_factory() as db:
        quest = db.get(Quest, trip_quest)
        quest.quest_def_id, quest.target = "dam_ra_khoi", 1
        db.commit()
    assert sailor.post(f"/quests/{trip_quest}/accept").status_code == 200
    sailor.dock()
    sailor.sail()
    done = sailor.post("/sea/trip/return", {}).json()["notifications"]
    assert any(n["type"] == "quest_completed" for n in done)


def test_shops_at_marsh_and_harbor(sailor: Sailor) -> None:
    x, y = DATA.maps["marsh"].building_door("Chợ Nổi Sen Hồng")
    sailor.stand("marsh", x, y + 14)
    assert sailor.post("/shop/buy", {**sailor.pos, "shop_id": "marsh_market", "item_code": "bait_worm", "quantity": 5}).status_code == 200
    sailor.setup(level=6)
    assert sailor.post("/fishing/rods/buy", {**sailor.pos, "level": 2}).json()["character"]["gear"]["rod_level"] == 2
    with sailor.client.session_factory() as db:
        assert quantity_of(db, sailor.id, "bait_worm") >= 25
    x, y = DATA.maps["harbor"].building_door("Tiệm Cần Câu Hải Đăng")
    sailor.stand("harbor", x, y + 14)
    assert sailor.post("/fishing/rods/buy", {**sailor.pos, "level": 3}).json()["character"]["gear"]["rod_level"] == 3
    x, y = DATA.maps["harbor"].building_door("Nhà Thuốc Cảng")
    sailor.stand("harbor", x, y + 14)
    bought = sailor.post("/shop/buy", {**sailor.pos, "shop_id": "pharmacy_harbor", "item_code": "med_seasick_pill", "quantity": 2})
    assert bought.status_code == 200, bought.text
    with sailor.client.session_factory() as db:
        assert db.scalar(select(func.count()).select_from(Boat)) == 0
