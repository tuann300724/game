"""Giai đoạn 6A: thể lực, thân nhiệt, độ ướt, bệnh, thuốc, giới hạn offline, ngất."""
from __future__ import annotations

import random
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.models import Character, CharacterVitals, StatusEffect
from app.services import vitals_service
from app.services import vitals_sim as sim
from app.services.game_data import get_game_data
from app.services.inventory_service import add_item, quantity_of
from tests.conftest import FakeClock, place

T0 = datetime(2026, 1, 1)
WINTER = sim.Air("winter", 12, "sunny")
SNOW = sim.Air("winter", 12, "snow")
RAIN = sim.Air("spring", 12, "rain")
MILD = sim.Air("spring", 12, "sunny")


def run(state: sim.State, minutes: float, air: sim.Air = MILD, exp: sim.Exposure = sim.Exposure(),
        gear: sim.Gear = sim.Gear(), seed: int = 1) -> sim.State:
    """Mô phỏng liên tục khi online: mỗi lần tính cách nhau tối đa 60 giây."""
    data, rng, now = get_game_data(), random.Random(seed), T0
    for _ in range(round(minutes)):
        sim.advance(data, state, gear, exp, lambda _t: air, now, now + timedelta(minutes=1), rng)
        now += timedelta(minutes=1)
        if state.fainted:
            break
    return state


# ---------- Luật thuần ----------
def test_stamina_regen_and_running() -> None:
    idle, sit, sleep = (run(sim.State(stamina=10, resting=r), 2, exp=sim.Exposure("indoor")).stamina for r in ("idle", "sit", "sleep"))
    assert 10 < idle < sit < sleep
    runner = run(sim.State(stamina=50, resting="sit"), 2, exp=sim.Exposure(moving=True))
    assert runner.stamina < 50 and runner.resting == "idle"


def test_low_stamina_slows_down_except_relaxed() -> None:
    data = get_game_data()
    tired, spent = sim.State(stamina=15), sim.State(stamina=0)
    assert sim.speed_mult(data, sim.State()) == 1 == sim.action_mult(data, sim.State())
    assert sim.speed_mult(data, spent) < sim.speed_mult(data, tired) < 1 < sim.action_mult(data, tired)
    assert sim.speed_mult(data, sim.State(stamina=0, relaxed=True)) == 1


def test_ambient_temperature() -> None:
    cfg = get_game_data().climate
    noon = sim.ambient_temp(cfg, WINTER, sim.Exposure())
    assert sim.ambient_temp(cfg, sim.Air("winter", 4, "sunny"), sim.Exposure()) < noon
    assert sim.ambient_temp(cfg, SNOW, sim.Exposure()) < noon
    assert sim.ambient_temp(cfg, sim.Air("summer", 12, "sunny"), sim.Exposure()) > noon
    assert sim.ambient_temp(cfg, WINTER, sim.Exposure(zone="mountain")) < noon
    assert sim.ambient_temp(cfg, SNOW, sim.Exposure("indoor")) == cfg.indoor_temp
    # Kiểu thời tiết (nắng gắt...) cộng thêm chênh lệch riêng
    assert sim.ambient_temp(cfg, sim.Air("winter", 12, "sunny", temp=2), sim.Exposure()) == pytest.approx(noon + 2)


def test_body_temperature_depends_on_clothes() -> None:
    night = sim.Air("winter", 21, "sunny")
    light = run(sim.State(), 20, night, gear=sim.Gear(insulation=3))
    warm = run(sim.State(), 20, night, gear=sim.Gear(insulation=25))
    assert light.body_temp < get_game_data().climate.body.cold_below < warm.body_temp
    # Mùa nóng thì ngược lại: đồ thoáng mát hơn áo phao
    heat = sim.Air("summer", 13, "sunny")
    assert run(sim.State(), 20, heat, gear=sim.Gear(insulation=20)).body_temp > run(sim.State(), 20, heat, gear=sim.Gear(breathability=5)).body_temp


def test_moving_keeps_warm_and_wet_chills() -> None:
    still = run(sim.State(), 5, WINTER).body_temp
    assert run(sim.State(), 5, WINTER, sim.Exposure(moving=True)).body_temp > still
    assert run(sim.State(wetness=100), 5, WINTER).body_temp < still


def test_wetness_in_rain_and_drying() -> None:
    soaked = run(sim.State(), 3, RAIN).wetness
    assert soaked > 30
    assert run(sim.State(), 3, RAIN, gear=sim.Gear(waterproof=90)).wetness < soaked / 5
    shelter = run(sim.State(wetness=80), 2, RAIN, sim.Exposure("shelter")).wetness
    indoor = run(sim.State(wetness=80), 2, RAIN, sim.Exposure("indoor")).wetness
    assert indoor < shelter < 80


def test_infection_chance_seeded() -> None:
    data = get_game_data()
    assert sim.infection_chance(data, sim.State()) == 0
    assert sim.infection_chance(data, sim.State(stamina=0)) == 0  # chỉ mệt thì không ốm
    cold = sim.State(cold_minutes=10)
    worst = sim.State(cold_minutes=10, wetness=90, stamina=5)
    assert 0 < sim.infection_chance(data, cold) < sim.infection_chance(data, worst)

    def sick(gear: sim.Gear, relaxed: bool = False) -> int:
        return sum(bool(run(sim.State(stamina=20, relaxed=relaxed), 20, SNOW, gear=gear, seed=i).illnesses) for i in range(60))

    exposed = sick(sim.Gear())
    assert 15 < exposed <= 60
    assert sick(sim.Gear(insulation=25, waterproof=90)) == 0
    assert sick(sim.Gear(), relaxed=True) < exposed / 2
    # Cùng seed cho cùng kết quả
    assert run(sim.State(), 20, SNOW, seed=7) == run(sim.State(), 20, SNOW, seed=7)


def test_incubation_can_be_avoided_indoors() -> None:
    early = run(sim.State(illnesses=[sim.Illness("cold", 20)]), 5, exp=sim.Exposure("indoor"))
    assert early.illnesses == [] and early.immune_until
    late = run(sim.State(illnesses=[sim.Illness("cold", 20)]), 6)
    assert sim.symptomatic(get_game_data(), late.illnesses[0])


def test_untreated_illness_gets_worse_and_sleep_heals() -> None:
    cold = sim.Illness("cold", 58, minutes=10, untreated=19)
    assert [i.kind for i in run(sim.State(illnesses=[cold]), 8).illnesses] == ["fever"]
    fever = sim.Illness("fever", 85, minutes=60, untreated=50)
    assert [i.kind for i in run(sim.State(illnesses=[fever]), 1).illnesses] == ["pneumonia"]
    s = run(sim.State(health=50, resting="sleep", illnesses=[sim.Illness("fever", 60, minutes=60)]), 16, exp=sim.Exposure("indoor"))
    assert s.illnesses == [] and s.health > 50


def test_offline_progress_is_capped() -> None:
    data = get_game_data()

    def away(hours: float) -> sim.State:
        s = sim.State(stamina=10, health=30, wetness=90, body_temp=35.2, illnesses=[sim.Illness("pneumonia", 70, minutes=60)])
        return sim.advance(data, s, sim.Gear(), sim.Exposure("indoor"), lambda _t: MILD, T0, T0 + timedelta(hours=hours), random.Random(1))

    half, week = away(0.6), away(168)
    assert week.health >= data.vitals.offline.min_health and not week.fainted
    assert week.illnesses[0].severity == pytest.approx(half.illnesses[0].severity, abs=0.1)
    assert week.stamina == 100 and week.wetness == 0 and week.body_temp == pytest.approx(37)


def test_seasons_cycle() -> None:
    from app.services.environment import WeatherTimeline, season_at

    cfg = get_game_data().environment
    days = [T0 + timedelta(days=d) for d in range(int(cfg.seasons.length_days * 4))]
    assert {season_at(d, cfg).id for d in days} == {"spring", "summer", "autumn", "winter"}
    timeline = WeatherTimeline(cfg)
    seen = {(season_at(d, cfg).id, timeline.weather_at(d + timedelta(hours=h))) for d in days for h in range(0, 20)}
    assert ("winter", "snow") in seen and ("summer", "snow") not in seen


# ---------- API ----------
@pytest.fixture()
def player(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> tuple[TestClient, dict, int]:
    monkeypatch.setattr(vitals_service, "air_at", lambda _t: MILD)
    monkeypatch.setattr(vitals_service, "rng", random.Random(1))
    r = client.post("/api/v1/auth/register", json={"username": "suckhoe", "password": "matkhau123"})
    headers = {"Authorization": f"Bearer {r.json()['access_token']}"}
    cfg = get_game_data().character
    r = client.post("/api/v1/characters", headers=headers, json={
        "name": "Khỏe", "hair_color": cfg.hair_colors[0].hex, "shirt_color": cfg.shirt_colors[0].hex})
    assert r.status_code == 201, r.text
    return client, headers, r.json()["character"]["id"]


def set_vitals(client: TestClient, cid: int, illness: tuple[str, float] | None = None, **values: object) -> None:
    from app.services import clock as game_clock

    with client.session_factory() as s:  # type: ignore[attr-defined]
        row = s.get(CharacterVitals, cid)
        for k, v in values.items():
            setattr(row, k, v)
        if illness:
            s.add(StatusEffect(character_id=cid, category="illness", kind=illness[0], severity=illness[1],
                               progress_minutes=30, started_at=game_clock.utcnow()))
        s.commit()


def give(client: TestClient, cid: int, code: str, qty: int = 5) -> None:
    with client.session_factory() as s:  # type: ignore[attr-defined]
        add_item(s, cid, code, qty)
        s.commit()


def farm_spot() -> dict:
    home = get_game_data().home
    ty, tx = next((y, r.index("F")) for y, r in enumerate(home.rows)
                  if "F" in r and get_game_data().garden.bed_at(r.index("F"), y) is None)  # luống có sẵn, không phải luống mua thêm
    return {"x": (tx + 0.5) * home.tile_size, "y": (ty + 0.5) * home.tile_size, "tile_x": tx, "tile_y": ty}


def test_work_costs_stamina_and_stops_when_exhausted(player, clock: FakeClock) -> None:
    client, headers, cid = player
    body = farm_spot()
    place(client, cid, "home", body["x"], body["y"])
    r = client.post("/api/v1/farm/till", headers=headers, json=body)
    assert r.status_code == 200, r.text
    assert r.json()["character"]["vitals"]["stamina"] == 100 - get_game_data().stamina_costs.actions["till"].cost

    set_vitals(client, cid, stamina=0)
    clock.advance(1)
    r = client.post("/api/v1/farm/water", headers=headers, json=body)
    assert (r.status_code, r.json()["error_code"]) == (409, "EXHAUSTED")
    # Chế độ thư giãn: vẫn làm được, và client không tự gửi chỉ số được
    r = client.put("/api/v1/characters/me/vitals/settings", headers=headers, json={"relaxed": True, "stamina": 100})
    assert r.json()["vitals"]["relaxed"] and r.json()["vitals"]["stamina"] < 1
    clock.advance(1)
    assert client.post("/api/v1/farm/water", headers=headers, json=body).status_code == 200


def test_severe_illness_blocks_heavy_work(player, clock: FakeClock) -> None:
    client, headers, cid = player
    body = farm_spot()
    place(client, cid, "home", body["x"], body["y"])
    set_vitals(client, cid, illness=("fever", 70))
    r = client.post("/api/v1/farm/till", headers=headers, json=body)
    assert (r.status_code, r.json()["error_code"]) == (409, "TOO_SICK")


@pytest.mark.usefixtures("empty_house")
def test_rest_recovers_over_time(player, clock: FakeClock) -> None:
    client, headers, cid = player
    set_vitals(client, cid, stamina=10)
    r = client.post("/api/v1/characters/me/rest", headers=headers, json={"mode": "sit"})
    assert r.json()["vitals"]["stamina"] == 10  # không hồi ngay lập tức
    clock.advance(60)
    assert client.get("/api/v1/characters/me/vitals", headers=headers).json()["vitals"]["stamina"] == pytest.approx(25)
    # Nhà không có giường
    r = client.post("/api/v1/characters/me/rest", headers=headers, json={"mode": "sleep"})
    assert r.json()["error_code"] == "NO_BED"


def test_right_and_wrong_medicine(player, clock: FakeClock) -> None:
    client, headers, cid = player
    for code in ("med_cold_medicine", "med_fever_reducer"):
        give(client, cid, code)

    def take(code: str):
        clock.advance(5)
        return client.post("/api/v1/characters/me/medicine", headers=headers, json={"item_code": code})

    assert take("med_cold_medicine").json()["error_code"] == "NOT_SICK"
    set_vitals(client, cid, illness=("cold", 70))
    wrong = take("med_fever_reducer").json()
    assert wrong["effective"] is False and wrong["inventory"][0]["quantity"] == 4
    assert wrong["character"]["vitals"]["illnesses"][0]["severity"] == 70

    right = take("med_cold_medicine").json()
    assert right["effective"] and right["character"]["vitals"]["illnesses"][0]["severity"] == 20
    assert take("med_cold_medicine").json()["error_code"] == "DOSE_TOO_SOON"
    clock.advance(16 * 60)
    assert take("med_cold_medicine").json()["character"]["vitals"]["illnesses"] == []


def test_daily_dose_limit(player, clock: FakeClock) -> None:
    client, headers, cid = player
    med = get_game_data().medicines.get("vitamin")
    give(client, cid, "med_vitamin", 10)
    codes = []
    for _ in range(med.max_per_day + 1):
        codes.append(client.post("/api/v1/characters/me/medicine", headers=headers, json={"item_code": "med_vitamin"}).status_code)
        clock.advance(med.interval_minutes * 60 + 1)
    assert codes == [200] * med.max_per_day + [409]


def test_pharmacy_exam_and_purchase(player, clock: FakeClock) -> None:
    client, headers, cid = player
    data = get_game_data()
    shop = next(s for s in data.shops.shops if s.sells_medicine)
    x, y = data.world.building_door(shop.building)
    assert client.post("/api/v1/characters/me/examine", headers=headers, json={"x": x, "y": y}).status_code == 409  # đang ở đảo nhà
    place(client, cid, "hub", x, y)
    set_vitals(client, cid, illness=("fever", 40))
    r = client.post("/api/v1/characters/me/examine", headers=headers, json={"x": x, "y": y})
    assert r.status_code == 200, r.text
    assert r.json()["diagnosis"][0]["recommended"] == ["med_fever_reducer"]
    clock.advance(1)
    order = {"x": x, "y": y, "shop_id": shop.id, "item_code": "med_fever_reducer", "quantity": 1}
    r = client.post("/api/v1/shop/buy", headers=headers, json=order)
    assert r.status_code == 200, r.text
    # Tiệm khác không bán thuốc; mua dồn dập bị giới hạn
    other = next(s for s in data.shops.shops if s.id == "general")
    assert client.post("/api/v1/shop/buy", headers=headers, json={**order, "shop_id": other.id}).json()["error_code"] == "NOT_FOR_SALE"
    codes = {client.post("/api/v1/shop/buy", headers=headers, json=order).json().get("error_code") for _ in range(12)}
    assert "RATE_LIMITED" in codes


def test_warm_food_helps_cold(player) -> None:
    client, headers, cid = player
    give(client, cid, "crop_pumpkin", 1)
    set_vitals(client, cid, illness=("cold", 40), stamina=20)
    v = client.post("/api/v1/characters/me/eat", headers=headers, json={"item_code": "crop_pumpkin"}).json()["character"]["vitals"]
    assert v["stamina"] > 20 and v["illnesses"][0]["severity"] < 40


@pytest.mark.parametrize(("map_id", "relaxed"), [("home", False), ("hub", False), ("home", True)])
def test_faint_when_health_runs_out(player, clock: FakeClock, map_id: str, relaxed: bool) -> None:
    client, headers, cid = player
    data = get_game_data()
    give(client, cid, "crop_carrot", 3)
    if map_id == "hub":
        place(client, cid, "hub", data.world.spawn.x, data.world.spawn.y)
    set_vitals(client, cid, illness=("pneumonia", 90), health=0.5, relaxed=relaxed)
    coins = client.get("/api/v1/characters/me", headers=headers).json()["character"]["coins"]
    clock.advance(60)
    c = client.get("/api/v1/characters/me", headers=headers).json()["character"]
    if relaxed:
        assert c["vitals"]["fainted"] is None and c["coins"] == coins
        return
    rules = data.vitals.faint
    assert c["vitals"]["fainted"]["fee"] == rules.fee and c["coins"] == coins - rules.fee
    assert c["vitals"]["health"] == rules.health and c["vitals"]["illnesses"][0]["severity"] <= rules.max_illness_severity
    pharmacy = next(s for s in data.shops.shops if s.sells_medicine).building
    wake = data.world.building_door(pharmacy) if map_id == "hub" else (data.home.spawn.x, data.home.spawn.y)
    assert (c["map_id"], c["x"], c["y"]) == (map_id, *wake)
    with client.session_factory() as s:  # type: ignore[attr-defined]
        assert quantity_of(s, cid, "crop_carrot") == 3
        assert s.get(Character, cid).coins == coins - rules.fee
    # Chỉ báo ngất một lần
    assert client.get("/api/v1/characters/me", headers=headers).json()["character"]["vitals"]["fainted"] is None


def test_clothing_totals(player) -> None:
    client, _, cid = player
    with client.session_factory() as s:  # type: ignore[attr-defined]
        c = s.get(Character, cid)
        c.outfit = "tee"
        thin = vitals_service.clothing(c)
        c.outfit = "puffer"
        assert vitals_service.clothing(c).insulation > thin.insulation + 10
        c.outfit = "raincoat"
        assert vitals_service.clothing(c).waterproof > thin.waterproof + 50
