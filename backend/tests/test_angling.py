"""Giai đoạn 8B: xác suất theo khu và mồi, độ sâu cần, đứt dây, độ tươi và giá, quá tải, sửa/chế cần, sổ, kỷ lục, giải đấu."""
from __future__ import annotations

import json
import random
import shutil
import subprocess
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.models import Character, CharacterRod, CollectionEntry, ContestEntry, FishCatch, FishingRecord, FishingSession, Gift
from app.services import catch_service, contest_service, stock_service, zone_service
from app.services import fishing_service as fs
from app.services.fishing_sim import MinigameParams, Sim, simulate
from app.services.game_data import get_game_data
from app.services.inventory_service import add_item, bag_load, quantity_of, remove_item
from tests.conftest import FakeClock, place
from tests.test_gameplay_api import LAKE_SHORE, cast_at, play_well
from tests.test_gear import Angler

API = "/api/v1"
DATA = get_game_data()
CFG = DATA.fish
FISH = CFG.fish_by_id()
BAITS = CFG.baits_by_id()


@pytest.fixture()
def angler(client: TestClient, clock: FakeClock) -> Angler:
    return Angler(client, clock)


def hook(monkeypatch: pytest.MonkeyPatch, fish: str, length: float | None = None, treasure: str | None = None) -> None:
    """Ép con cá (hoặc báu vật) sẽ cắn câu."""
    monkeypatch.setattr(fs, "roll_treasure", lambda *a: CFG.treasure_by_id()[treasure] if treasure else None)
    monkeypatch.setattr(fs, "fish_probabilities", lambda *a, **k: {fish: 1.0})
    if length is not None:
        monkeypatch.setattr(fs, "roll_size", lambda *a: length)


def pull_up(a: Angler, toggles: list[int] | None = None, **kw) -> dict:
    body = a.cast(**kw).json()
    assert body.get("landed"), body
    plays, ticks = play_well(body["minigame"]) if toggles is None else (toggles, 600)
    res = a.post("/fishing/reel", {"session_id": body["session_id"], "toggles": plays}, wait=body["bite_in_seconds"] + ticks / 60 + 0.5)
    return {"cast": body, **res.json()}


def sell(a: Angler, items: dict[str, int], shop: str = "fish"):
    b = next(s for s in DATA.shops.shops if s.id == shop)
    map_id = DATA.shop_map(b)
    x, y = DATA.maps[map_id].building_door(b.building)
    a.go({"x": x, "y": y + 14}, map_id)
    return a.post("/shop/sell-many", {"x": x, "y": y + 14, "shop_id": shop, "items": items})


# ---------- Xác suất ----------
def test_species_stay_in_their_area() -> None:
    assert 12 <= sum(bool(set(f.locations) & set(a.locations)) for a in CFG.areas if a.id == "marsh" for f in CFG.fish)
    for loc in CFG.locations:
        probs = fs.fish_probabilities(CFG, loc, 20, "rain", 6, season="summer", fog=True)
        assert sum(probs.values()) == pytest.approx(1) and all(loc in FISH[f].locations for f in probs)


def test_right_bait_raises_its_fish_with_fixed_seed() -> None:
    def caught(bait: str) -> Counter:
        r = random.Random(8)
        probs = fs.fish_probabilities(CFG, "marsh_reed", 20, "sunny", 2, BAITS[bait], season="spring")
        return Counter(fs.roll_fish(r, probs) for _ in range(20_000))

    worm, cricket = caught("worm"), caught("cricket")
    assert cricket["ech_ao"] > worm["ech_ao"] * 1.5  # ếch mê dế
    assert worm["luon_dam"] > cricket["luon_dam"] * 1.5  # lươn thích giun
    assert caught("worm") == worm  # cùng seed cho cùng kết quả


def test_season_weather_and_fog() -> None:
    base = {"hour": 12, "rod_level": 2}
    spring = fs.fish_probabilities(CFG, "marsh_lotus", weather="sunny", season="spring", **base)
    winter = fs.fish_probabilities(CFG, "marsh_lotus", weather="sunny", season="winter", **base)
    assert spring["koi_ngu_sac"] > winter["koi_ngu_sac"] > 0  # mùa chỉ làm dễ gặp hơn, không biến mất
    dragon = {"location": "marsh_deep", "weather": "rain", "rod_level": 6}
    assert "rong_suong" not in fs.fish_probabilities(CFG, hour=22, **dragon)
    assert fs.fish_probabilities(CFG, hour=22, fog=True, **dragon)["rong_suong"] > 0
    assert "rong_suong" not in fs.fish_probabilities(CFG, hour=12, fog=True, **dragon)


def test_rod_depth_gates_deep_species() -> None:
    squid = FISH["muc_khong_lo"]
    reach = [r.level for r in CFG.rods if "muc_khong_lo" in fs.fish_probabilities(CFG, "sea_deep", 22, "sunny", r.level)]
    assert reach == [r.level for r in CFG.rods if r.max_depth >= squid.depth[0]] == [5, 6]
    assert squid.min_rod_level == 5


def test_no_fish_within_reach_costs_nothing(angler: Angler, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(fs, "roll_treasure", lambda *a: None)
    monkeypatch.setattr(fs, "fish_probabilities", lambda *a, **k: {})
    assert angler.cast().json()["error_code"] == "NO_FISH_HERE"
    assert (angler.durability(), angler.bait(), angler.sessions()) == (40, 20, 0)


def test_pity_is_mild_and_resets(angler: Angler, monkeypatch: pytest.MonkeyPatch) -> None:
    pity = CFG.config.pity
    assert pity.mult(0) == 1 < pity.mult(5) < pity.mult(50) == pity.max_mult <= 2

    def misses() -> int:
        with angler.client.session_factory() as db:
            return db.get(Character, angler.cid).fish_pity

    hook(monkeypatch, "diec_bac")
    for n in (1, 2):
        assert pull_up(angler)["caught"]
        assert misses() == n
    hook(monkeypatch, "koi_dao")
    assert pull_up(angler)["caught"] and misses() == 0


# ---------- Minigame ----------
def test_difficulty_depends_on_fish_rod_and_tackle() -> None:
    rod, best = CFG.rod(2), CFG.rod(6)
    easy = fs.minigame_params("lake", rod, fish=FISH["bong_sua"], kg=0.3)
    hard = fs.minigame_params("lake", rod, fish=FISH["rong_ngoc"], kg=5)
    assert hard.fish_speed > easy.fish_speed and hard.zone_size < easy.zone_size and hard.progress_gain < easy.progress_gain
    strong = fs.minigame_params("lake", best, fish=FISH["rong_ngoc"], kg=5)
    assert strong.zone_size > hard.zone_size and strong.start_progress > hard.start_progress
    assert hard.hold_surge > 0 == strong.hold_surge == easy.hold_surge  # cần khỏe thì không còn căng dây
    t = CFG.tackle_by_id()
    helped = fs.minigame_params("lake", rod, tackle={"line": t["line_3"], "net": t["net_1"]}, fish=FISH["rong_ngoc"], kg=5)
    assert helped.hold_surge < hard.hold_surge and helped.progress_loss < hard.progress_loss
    # Cần nước mặn đem câu hồ thì vùng xanh hẹp lại
    assert fs.minigame_params("lake", CFG.rod(4)).zone_size < fs.minigame_params("sea", CFG.rod(4)).zone_size


def test_line_snaps_when_rod_is_too_weak(angler: Angler, monkeypatch: pytest.MonkeyPatch) -> None:
    hook(monkeypatch, "tai_tuong", length=60)  # con to nhất: 5,5 kg, cần tre chỉ chịu 4 kg
    body = angler.cast().json()
    assert body["minigame"]["hold_surge"] > 0
    held = [1]  # giữ cần không buông
    outcome, ticks = simulate(body["minigame"]["seed"], _params(body), held)
    assert outcome == "snap"
    res = angler.post("/fishing/reel", {"session_id": body["session_id"], "toggles": held}, wait=body["bite_in_seconds"] + ticks / 60 + 0.5).json()
    assert res["caught"] is False and res["reason"] == "snapped" and "Đứt dây" in res["message"]
    with angler.client.session_factory() as db:
        assert db.scalar(select(func.count()).select_from(FishCatch)) == 0 and db.scalar(select(func.count()).select_from(FishingRecord)) == 0


def _params(body: dict) -> MinigameParams:
    return MinigameParams(**{k: body["minigame"][k] for k in MinigameParams.__dataclass_fields__})


def patient(p: MinigameParams, seed: int) -> str:
    """Người chơi biết nhả dây lúc cá vùng."""
    s, hold = Sim(seed, p), False
    while s.result is None:
        hold = s.fish_pos > s.zone_pos + p.zone_size / 2 + s.zone_vel * 0.25 or s.tick < 2
        if s.tension > 0.72 or (s.surging and s.tension > 0.45):
            hold = False
        s.step(hold)
    return s.result


def test_skill_beats_strain_until_the_gear_is_hopeless() -> None:
    fish, rod = FISH["ngu_xanh"], CFG.rod(3)

    def wins(kg: float) -> int:
        return sum(patient(fs.minigame_params("sea_deep", rod, fish=fish, kg=kg), seed) == "win" for seed in range(60))

    assert wins(rod.pull_kg * 0.8) > 54 and wins(rod.pull_kg * 2.8) < 6


@pytest.mark.skipif(shutil.which("node") is None, reason="máy không có Node để so với bản JavaScript")
def test_python_and_javascript_play_the_same_game(tmp_path: Path) -> None:
    cases = []
    for seed, fish, kg, level in ((1, "diec_bac", 0.4, 1), (77, "tai_tuong", 5.5, 1), (4_000_000_000, "ngu_xanh", 15, 3), (9, "thuy_quai", 30, 5)):
        p = fs.minigame_params(FISH[fish].locations[0], CFG.rod(level), fish=FISH[fish], kg=kg)
        r = random.Random(seed)
        toggles = sorted(r.sample(range(1, 900), 60))
        cases.append({"seed": seed, "p": p.__dict__, "toggles": toggles, "want": list(simulate(seed, p, toggles))})
    script = tmp_path / "same.mjs"
    sim = (Path(__file__).resolve().parents[2] / "frontend/src/systems/fishingSim.js").as_uri()
    script.write_text(f"""import {{ createSim }} from {json.dumps(sim)};
const out = {json.dumps(cases)}.map(({{ seed, p, toggles }}) => {{
  const s = createSim(seed, p); const at = new Set(toggles); let hold = false;
  while (!s.result) {{ if (at.has(s.tick)) hold = !hold; s.step(hold); }}
  return [s.result, s.tick];
}});
console.log(JSON.stringify(out));""", encoding="utf-8")
    out = subprocess.run(["node", str(script)], capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    assert json.loads(out.stdout) == [c["want"] for c in cases]
    assert "snap" in {c["want"][0] for c in cases}


# ---------- Server giữ bí mật ----------
def test_server_decides_and_never_leaks_the_catch(angler: Angler, monkeypatch: pytest.MonkeyPatch) -> None:
    hook(monkeypatch, "rong_ngoc", length=118)
    angler.set(skill=15, rod=(6, 100), rod_level=6)
    body = angler.cast().json()
    text = json.dumps({k: v for k, v in body.items() if k != "character"})
    assert "rong_ngoc" not in text and "118" not in text and body["hint"] in ("small", "medium", "big")
    with angler.client.session_factory() as db:
        plan = db.get(FishingSession, body["session_id"]).plan
    assert plan["fish"] == "rong_ngoc" and plan["kg"] == fs.weight_of(FISH["rong_ngoc"], 118)
    # Client tự khai cá và cân nặng thì cũng bị bỏ qua
    toggles, ticks = play_well(body["minigame"])
    monkeypatch.setattr(fs, "fish_probabilities", lambda *a, **k: {"voi_bong": 1.0})
    res = angler.post("/fishing/reel", {"session_id": body["session_id"], "toggles": toggles, "fish": "voi_bong", "kg": 999},
                      wait=body["bite_in_seconds"] + ticks / 60 + 0.5).json()
    assert (res["fish"]["id"], res["fish"]["kg"]) == ("rong_ngoc", plan["kg"])
    # Rơi kèm vảy rồng để chế cần huyền thoại
    assert {"item_code": "treasure_dragon_scale", "quantity": 1} in res["inventory"]


def test_weak_sense_gives_no_hint(angler: Angler, monkeypatch: pytest.MonkeyPatch) -> None:
    hook(monkeypatch, "diec_bac")
    assert angler.cast().json()["hint"] is None


# ---------- Độ tươi, cân nặng và giá ----------
def keep(a: Angler, fish: str, *sizes: float) -> None:
    """Cho vào túi những con cá có cân nặng riêng."""
    with a.client.session_factory() as db:
        for kg in sizes:
            catch_service.add(db, a.cid, FISH[fish], 50, kg, "bag", a.clock.now)
            add_item(db, a.cid, f"fish_{fish}", 1)
        db.commit()


def test_fresh_and_heavy_fish_sell_for_more(angler: Angler) -> None:
    f = FISH["chep_keo"]
    lo, hi = f.kg
    tiers = [t.price_mult for t in CFG.freshness.tiers]
    assert tiers == sorted(tiers, reverse=True)
    assert catch_service.unit_value(f, hi, 1) > catch_service.unit_value(f, lo, 1) > catch_service.unit_value(f, lo, 0)
    keep(angler, "chep_keo", lo, hi)
    angler.set(coins=0)
    assert sell(angler, {"fish_chep_keo": 1}).json()["character"]["coins"] == catch_service.unit_value(f, lo, 1)  # cùng độ tươi: con câu trước
    angler.clock.advance(CFG.freshness.bag_minutes * 60)  # con còn lại đã ươn hẳn
    entry = next(i for i in angler.client.get(f"{API}/inventory", headers=angler.headers).json()["items"] if i["item_code"] == "fish_chep_keo")
    assert entry["units"][0]["freshness"] == 0 and entry["units"][0]["state"] == "Ươn"
    angler.set(coins=0)
    assert sell(angler, {"fish_chep_keo": 1}).json()["character"]["coins"] == entry["units"][0]["value"] == catch_service.unit_value(f, hi, 0)


def test_ice_and_cooler_keep_fish_fresh(angler: Angler) -> None:
    f = FISH["chep_keo"]
    keep(angler, "chep_keo", 1.2)
    with angler.client.session_factory() as db:
        catch_service.add(db, angler.cid, f, 30, 1.2, "hold", angler.clock.now)
        db.commit()
    angler.clock.advance(60 * 60)

    def fresh(place: str) -> float:
        with angler.client.session_factory() as db:
            return catch_service.units(db, angler.cid, place)["fish_chep_keo"][0]["freshness"]

    bare = fresh("bag")
    assert bare == pytest.approx(0.5) and fresh("hold") > 0.9
    harbor = _harbor(angler)
    angler.set(coins=5000, skill=3)
    assert angler.post("/fishing/tackle/buy", {**harbor, "tackle": "cooler_1"}).status_code == 200
    assert fresh("bag") > bare
    assert angler.gear()["tackle"] == ["cooler_1"]


def _harbor(a: Angler) -> dict:
    x, y = DATA.maps["harbor"].building_door("Tiệm Cần Câu Hải Đăng")
    pos = {"x": x, "y": y + 14}
    a.go(pos, "harbor")
    return pos


def test_heavy_catch_fills_the_bag(angler: Angler, monkeypatch: pytest.MonkeyPatch) -> None:
    keep(angler, "voi_bong", 18.0)  # balo nhỏ chỉ mang 20 kg
    with angler.client.session_factory() as db:
        load = bag_load(db, angler.cid)
        assert load.weight == pytest.approx(18.38, abs=0.01)  # 18 kg cá + 0,38 kg hạt giống, mồi and load.heavy
    hook(monkeypatch, "tai_tuong", length=55)
    angler.set(skill=10, rod=(3, 90), rod_level=3)
    res = pull_up(angler)
    assert res["caught"] and res["released"] and res["inventory"] == []  # vẫn vào sổ nhưng không mang nổi
    with angler.client.session_factory() as db:
        assert quantity_of(db, angler.cid, "fish_tai_tuong") == 0
        assert db.get(CollectionEntry, (angler.cid, "tai_tuong")).count == 1
        # Cá to chiếm nhiều ô hơn cá nhỏ
        assert DATA.carry.stack_of("fish_voi_bong") < DATA.carry.stack_of("fish_tai_tuong") <= DATA.carry.stack_of("crop_pumpkin")
        remove_item(db, angler.cid, "fish_voi_bong", 1)
        db.commit()
        assert db.scalar(select(func.count()).select_from(FishCatch)) == 0 and not bag_load(db, angler.cid).heavy


def test_full_bag_refuses_before_charging(angler: Angler) -> None:
    with angler.client.session_factory() as db:
        add_item(db, angler.cid, "crop_rice", 65)  # gần chạm 20 kg
        add_item(db, angler.cid, "seed_tulip", 1)
        db.commit()
    assert angler.cast().json()["error_code"] == "BAG_FULL"
    assert (angler.durability(), angler.bait()) == (40, 20)


def test_market_prices_by_water_and_restaurant_wishlist(angler: Angler) -> None:
    now = angler.clock.now
    shops = {s.id: s for s in DATA.shops.shops}
    days = [now + timedelta(days=i) for i in range(40)]
    fresh_fish = [stock_service.buy_mult(shops["marsh_market"], "fish_bong_sen", d) for d in days]
    assert len(set(fresh_fish)) > 5 and 1.15 * 0.9 <= min(fresh_fish) and max(fresh_fish) <= 1.15 * 1.1 + 1e-9
    assert sum(fresh_fish) > sum(stock_service.buy_mult(shops["marsh_market"], "fish_bac_ma", d) for d in days)
    assert all(stock_service.buy_mult(shops["fish"], "fish_bong_sen", d) == 1 for d in days)
    # Nhà hàng: chỉ mua vài loài đang cần, phải còn tươi, trả giá cao
    place_ = shops["sea_restaurant"]
    want = stock_service.wanted_today(place_, now)
    other = next(f.id for f in CFG.fish if f.id not in want)
    assert len(want) == place_.wanted.species
    kg = FISH[want[0]].kg[0]
    keep(angler, want[0], kg, kg)
    keep(angler, other, FISH[other].kg[0])
    angler.set(coins=0)
    assert sell(angler, {f"fish_{other}": 1}, "sea_restaurant").json()["error_code"] == "NOT_WANTED"
    paid = sell(angler, {f"fish_{want[0]}": 1}, "sea_restaurant").json()["character"]["coins"]
    assert paid == catch_service.rounded(catch_service.unit_value(FISH[want[0]], kg, 1) * place_.wanted.mult)
    with angler.client.session_factory() as db:  # cá cất tủ rồi lấy ra không lừa được bếp
        add_item(db, angler.cid, f"fish_{want[1]}", 1)
        db.commit()
    assert sell(angler, {f"fish_{want[1]}": 1}, "sea_restaurant").json()["error_code"] == "NOT_FRESH"
    angler.clock.advance(CFG.freshness.bag_minutes * 60 * 0.9)
    if want[0] in stock_service.wanted_today(place_, angler.clock.now):
        assert sell(angler, {f"fish_{want[0]}": 1}, "sea_restaurant").json()["error_code"] == "NOT_FRESH"


# ---------- Tiệm, cần, phụ kiện ----------
def test_each_shop_sells_its_own_gear(angler: Angler) -> None:
    angler.set(coins=60_000, skill=15)
    assert angler.shop("/fishing/rods/buy", level=5).json()["error_code"] == "NOT_FOR_SALE"  # tiệm làng chỉ có cần bậc thấp
    assert angler.shop("/fishing/rods/buy", level=6).json()["error_code"] == "NOT_FOR_SALE"
    pos = _harbor(angler)
    shelf = {e["code"]: e for e in angler.client.get(f"{API}/shops/harbor_rods/shelf", headers=angler.headers).json()["items"]}
    assert "rod:6" not in shelf and shelf["rod:5"]["stock"] == 2 and 26000 * 0.9 <= shelf["rod:5"]["price"] <= 26000 * 1.1
    res = angler.post("/fishing/rods/buy", {**pos, "level": 5}).json()
    assert res["character"]["coins"] == 60_000 - shelf["rod:5"]["price"] and res["character"]["gear"]["rod_level"] == 5
    again = {e["code"]: e for e in angler.client.get(f"{API}/shops/harbor_rods/shelf", headers=angler.headers).json()["items"]}
    assert again["rod:5"]["stock"] == 1
    # Phụ kiện: mua món tốt hơn rồi thì không mua lùi; áo phao vào thẳng tủ đồ
    assert angler.post("/fishing/tackle/buy", {**pos, "tackle": "line_2"}).status_code == 200
    assert angler.post("/fishing/tackle/buy", {**pos, "tackle": "line_1"}).json()["error_code"] == "TACKLE_OWNED"
    vest = {**pos, "shop_id": "harbor_rods", "item_code": "outfit:life_vest", "quantity": 1}
    assert angler.post("/shop/buy", vest).status_code == 200
    assert angler.post("/shop/buy", vest).json()["error_code"] == "ALREADY_OWNED"


def test_rotating_stock_changes_daily(clock: FakeClock) -> None:
    shop = next(s for s in DATA.shops.shops if s.id == "harbor_rods")
    rotating = {e.code for e in shop.catalog if e.rotating}
    shown = [{e.code for e in stock_service.on_shelf(shop, clock.now + timedelta(days=i))} for i in range(40)]
    assert all(len(s & rotating) == shop.daily_items and "rod:4" in s for s in shown)
    assert set().union(*shown) >= rotating


def test_repair_never_loses_the_rod(angler: Angler) -> None:
    angler.set(coins=5000, skill=10, rod=(4, 0), rod_level=4)
    assert angler.cast().json()["error_code"] == "ROD_BROKEN"
    pos = _harbor(angler)
    res = angler.post("/fishing/rods/repair", {**pos, "level": 4}).json()
    assert res["character"]["coins"] == 5000 - CFG.rod(4).repair_cost and angler.durability(4) == CFG.rod(4).durability


def test_craft_legendary_rod(angler: Angler) -> None:
    craft = CFG.rod(6).craft
    angler.set(coins=craft.coins, skill=CFG.rod(6).required_fishing_level)
    pos = _harbor(angler)
    go = lambda: angler.post("/fishing/rods/craft", {**pos, "level": 6}).json()  # noqa: E731
    assert go()["error_code"] == "ROD_NOT_OWNED"
    angler.set(rod=(5, 100))
    assert go()["error_code"] == "NOT_ENOUGH_ITEMS"
    with angler.client.session_factory() as db:
        for code, qty in craft.items.items():
            add_item(db, angler.cid, code, qty)
        db.commit()
    done = go()
    assert done["character"]["coins"] == 0 and done["character"]["gear"]["rod_level"] == 6
    assert {i["quantity"] for i in done["inventory"]} == {0}
    assert go()["error_code"] == "ROD_OWNED"


# ---------- Báu vật ----------
def test_treasures(angler: Angler, monkeypatch: pytest.MonkeyPatch) -> None:
    r = random.Random(3)
    hits = sum(fs.roll_treasure(r, CFG, "lake") is not None for _ in range(20_000)) / 20_000
    assert hits == pytest.approx(CFG.config.treasure_chance, abs=0.005) and hits < 0.05
    assert all((t := fs.roll_treasure(r, CFG, "lake")) is None or t.id not in ("coral", "dragon_scale") for _ in range(5000))
    angler.set(coins=0)
    hook(monkeypatch, "diec_bac", treasure="old_chest")
    chest = pull_up(angler)
    assert 80 <= chest["character"]["coins"] <= 320 and chest["treasure"]["kind"] == "coins"
    hook(monkeypatch, "diec_bac", treasure="antique")
    assert "kho nội thất" in pull_up(angler)["message"]
    storage = angler.client.get(f"{API}/houses/me", headers=angler.headers).json()["storage"]
    assert sum(storage.get(i, 0) for i in CFG.treasure_by_id()["antique"].furniture) == 1
    # Túi đầy thì vật hiếm vào hộp quà chứ không mất
    monkeypatch.setattr(fs, "bag_room", lambda db, cid, code: 0 if code.startswith("treasure_") else 1)
    hook(monkeypatch, "diec_bac", treasure="pearl")
    assert pull_up(angler)["inventory"] == []
    with angler.client.session_factory() as db:
        assert db.scalars(select(Gift).where(Gift.character_id == angler.cid)).one().items == [{"kind": "item", "code": "treasure_pearl", "qty": 1}]


def test_found_furniture_is_not_sold(angler: Angler) -> None:
    x, y = DATA.world.building_door("Xưởng Mộc")
    angler.set(coins=9999)
    angler.go({"x": x, "y": y + 14})
    assert angler.post("/furniture/buy", {"x": x, "y": y + 14, "furniture_id": "mo_neo_co", "quantity": 1}).json()["error_code"] == "NOT_FOR_SALE"


# ---------- Sổ và kỷ lục ----------
def test_collection_records_and_full_set(angler: Angler, monkeypatch: pytest.MonkeyPatch) -> None:
    hook(monkeypatch, "diec_bac", length=12)
    first = pull_up(angler)
    assert first["first_time"] and first["island_record"]
    hook(monkeypatch, "diec_bac", length=19)
    big = pull_up(angler)
    assert big["new_record"] and big["island_record"] and big["fish"]["kg"] > first["fish"]["kg"]
    hook(monkeypatch, "diec_bac", length=10)
    small = pull_up(angler)
    assert not small["new_record"] and not small["island_record"]
    book = angler.client.get(f"{API}/fishing/collection", headers=angler.headers).json()
    seen = {f["id"]: f for f in book["fish"]}
    assert seen["diec_bac"]["best_kg"] == big["fish"]["kg"] and seen["diec_bac"]["island_record"]["is_me"]
    assert seen["koi_dao"]["name"] == "???" and seen["koi_dao"]["desc"] is None and seen["koi_dao"]["baits"] == []
    village = next(a for a in book["areas"] if a["id"] == "village")
    assert (village["caught"], village["total"]) == (1, len(fs.area_species(CFG, ["lake", "sea"])))
    # Còn thiếu đúng một loài là đủ bộ → thành tựu
    with angler.client.session_factory() as db:
        for f in fs.area_species(CFG, ["lake", "sea"]) - {"diec_bac", "bong_sua"}:
            db.add(CollectionEntry(character_id=angler.cid, fish_id=f, count=1, best_size=1, best_kg=1, first_caught_at=angler.clock.now))
        db.commit()
    hook(monkeypatch, "bong_sua")
    assert "bo_village" in {n.get("id") for n in pull_up(angler)["notifications"]}


# ---------- Giải đấu tuần ----------
def test_contest_weeks() -> None:
    offset = timedelta(hours=DATA.environment.clock.utc_offset_hours)
    monday = datetime(2026, 12, 14) - offset
    week = contest_service.week_of(monday)
    assert contest_service.week_bounds(week) == (monday, monday + timedelta(days=7))
    assert contest_service.week_of(monday - timedelta(seconds=1)) == week - 1
    assert {contest_service.theme_of(week + i).id for i in range(3)} == {t.id for t in DATA.contests.themes}


def test_contest_join_rank_and_prizes(client: TestClient, clock: FakeClock, monkeypatch: pytest.MonkeyPatch) -> None:
    a = Angler(client, clock)
    monkeypatch.setattr(contest_service, "theme_of", lambda week: DATA.contests.theme("open"))
    b = object.__new__(Angler)
    from tests.test_islands import make_player

    b.client, b.clock = client, clock
    b.headers, b.cid, _ = make_player(client, "nguoi_cau_hai")
    for who in (a, b):
        who.set(coins=100, skill=1, baits={"worm": 20})
    assert a.post("/fishing/contest/join", {}).json()["error_code"] == "SKILL_TOO_LOW"
    for who in (a, b):
        who.set(skill=5)
        who.go(LAKE_SHORE)
    hook(monkeypatch, "chep_keo", length=44)
    pull_up(a)  # câu trước khi ghi danh thì không tính
    a.set(coins=100)  # thành tựu con cá đầu tiên vừa thưởng xu
    assert a.post("/fishing/contest/join", {}).json()["character"]["coins"] == 100 - DATA.contests.entry_fee
    assert a.post("/fishing/contest/join", {}).json()["error_code"] == "CONTEST_JOINED"
    assert a.client.get(f"{API}/fishing/contest", headers=a.headers).json()["contest"]["my_kg"] == 0
    b.post("/fishing/contest/join", {})
    hook(monkeypatch, "chep_keo", length=30)
    light = pull_up(a)
    hook(monkeypatch, "chep_keo", length=40)
    heavy = pull_up(b)
    assert light["contest_best"] and heavy["contest_best"]
    board = a.client.get(f"{API}/fishing/contest", headers=a.headers).json()["contest"]
    assert [(r["rank"], r["character_id"], r["kg"]) for r in board["rows"]] == [(1, b.cid, heavy["fish"]["kg"]), (2, a.cid, light["fish"]["kg"])]
    assert board["my_rank"] == 2
    # Sang tuần mới: giải cũ được chốt đúng một lần, quà nằm trong hộp quà
    clock.advance(8 * 86400)
    for _ in range(2):
        last = a.client.get(f"{API}/fishing/contest", headers=a.headers).json()["contest"]["last_week"]
    assert last is None or last["rows"][0]["character_id"] == b.cid
    with client.session_factory() as db:
        gifts = {g.character_id: g for g in db.scalars(select(Gift))}
        assert db.scalar(select(func.count()).select_from(Gift)) == 2
        assert gifts[b.cid].coins == DATA.contests.prizes[0].coins and gifts[a.cid].coins == DATA.contests.prizes[1].coins
        assert {e.character_id: e.rank for e in db.scalars(select(ContestEntry))} == {b.cid: 1, a.cid: 2}


def test_contest_theme_filters_location() -> None:
    fresh, coast = DATA.contests.theme("fresh"), DATA.contests.theme("coast")
    assert contest_service.counts(fresh, "marsh_deep") and contest_service.counts(fresh, "lake") and not contest_service.counts(fresh, "sea_deep")
    assert contest_service.counts(coast, "sea_bay") and not contest_service.counts(coast, "lake")


# ---------- Cân bằng ----------
def test_fishing_is_not_a_money_printer() -> None:
    """Câu bền vững (có ngồi nghỉ bù thể lực) bằng cần tre chỉ ngang làm ruộng; khơi xa lời hơn nhưng không quá 6 lần."""
    farm = max((sum(c.yield_) / 2 * c.sell_price - c.seed_price) * 39 / c.grow_minutes * 60 for c in DATA.crops.crops if c.seed_price < 100)

    def income(loc: str, level: int, bait: str, kg_cap: float, travel: float) -> float:
        rod, b = CFG.rod(level), BAITS[bait]
        probs = fs.fish_probabilities(CFG, loc, 13, "sunny", level, b, 0.7)
        worth = sum(p * FISH[k].price * 1.17 for k, p in probs.items()) * 0.85 - b.price - rod.repair_cost / rod.durability
        kg = sum(p * sum(FISH[k].kg) / 2 * 0.65 for k, p in probs.items())
        n, cycle = kg_cap / kg, 6.5 + sum(rod.bite_seconds) / 2 + 3 / 15 * 60
        return n * worth / (n * cycle + travel) * 3600

    assert income("lake", 1, "worm", 18, 60) < farm * 1.3
    assert income("sea_deep", 5, "minnow", 125, 150) < farm * 6


def test_zone_stock_still_shared(client: TestClient, clock: FakeClock) -> None:
    assert zone_service.spot_at(DATA.maps["marsh"], 24 * 32, 18 * 32).id == "marsh_hole"


def test_old_rod_owner_keeps_everything(client: TestClient, clock: FakeClock) -> None:
    """Người chơi cũ có cần cấp 4: vẫn dùng được, chỉ đổi tên và thêm chỉ số."""
    a = Angler(client, clock)
    a.set(skill=10, rod=(4, 130), rod_level=4)
    place(client, a.cid, "hub", **LAKE_SHORE)
    assert a.post("/fishing/cast", cast_at(LAKE_SHORE)).json()["landed"]
    with client.session_factory() as db:
        assert db.get(CharacterRod, (a.cid, 4)).durability == 129
