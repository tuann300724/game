"""Ba loại kinh nghiệm: lợi ích theo mốc, thể lực lẻ, thời gian chờ, và mỗi việc chỉ tăng đúng loại của nó."""
from __future__ import annotations

import random

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.models import Character, CharacterSkill, FarmPlot
from app.services import fishing_service, vitals_service
from app.services import vitals_sim as sim
from app.services.fishing_service import bite_delay
from app.services.game_data import Perk, get_game_data
from app.services.inventory_service import add_item
from app.services.progression import benefits
from app.services.rate_limit import rate_limiter
from tests.conftest import FakeClock, place
from tests.test_gameplay_api import LAKE_SHORE, cast_at, play_well
from tests.test_vitals import MILD, farm_spot, player, run, set_vitals  # noqa: F401


def set_level(client: TestClient, cid: int, code: str, level: int, exp: int = 0) -> None:
    with client.session_factory() as s:  # type: ignore[attr-defined]
        row = s.get(Character, cid) if code == "total" else s.scalar(
            select(CharacterSkill).where(CharacterSkill.character_id == cid, CharacterSkill.skill_code == code))
        row.level, row.exp = level, exp
        s.commit()


# ---------- Bảng mốc ----------
@pytest.mark.parametrize(("level", "stamina", "bite", "action"), [
    (1, 0, 0, 0), (5, .12, .08, .10), (10, .24, .16, .20), (15, .32, .23, .27), (20, .40, .30, .35),
    (3, .06, .04, .05), (7, .168, .112, .14), (12, .272, .188, .228), (99, .40, .30, .35),  # cấp ở giữa, quá mốc cuối
])
def test_skill_benefits(level: int, stamina: float, bite: float, action: float) -> None:
    assert benefits("fishing", level) == pytest.approx({"stamina_less": stamina, "bite_faster": bite})
    assert benefits("farming", level) == pytest.approx({"stamina_less": stamina, "action_faster": action})


def test_total_level_makes_walking_easier() -> None:
    less = [benefits("total", lv)["walk_stamina_less"] for lv in (1, 2, 11, 21, 50)]
    assert less == pytest.approx([0, .01, .10, .20, .20])
    walk = sim.Exposure(moving=True)
    fresh, veteran = run(sim.State(), 10, exp=walk), run(sim.State(walk_less=.2), 10, exp=walk)
    assert 100 - veteran.stamina == pytest.approx((100 - fresh.stamina) * .8)


@pytest.mark.parametrize("levels", [[[2, 0]], [[1, 0], [5, .2], [4, .3]], [[1, .2], [5, .1]], [[1, 0], [5, 1]]])
def test_bad_milestones_are_rejected(levels: list) -> None:
    with pytest.raises(ValueError):
        Perk(text="{value}%", levels=levels)


# ---------- Câu cá ----------
def test_bite_time_stacks_but_never_below_one_second() -> None:
    cfg = get_game_data().fish
    baits = cfg.baits_by_id()
    assert bite_delay(cfg, 10, baits["worm"], .5, 1) == 10
    assert bite_delay(cfg, 10, baits["worm"], .5, 10) == pytest.approx(8.4)
    assert bite_delay(cfg, 10, baits["dough"], 1, 20) == pytest.approx(10 * .8 * .7 * cfg.casting.perfect_bite_mult)
    assert bite_delay(cfg, 1.2, baits["sparkle"], 1, 20) == 1


def test_fishing_raises_total_and_fishing_only(player, clock: FakeClock, monkeypatch: pytest.MonkeyPatch) -> None:
    client, headers, cid = player
    monkeypatch.setattr(fishing_service, "rng", random.Random(7))
    place(client, cid, "hub", LAKE_SHORE["x"], LAKE_SHORE["y"])
    clock.advance(1)
    cast = client.post("/api/v1/fishing/cast", headers=headers, json=cast_at(LAKE_SHORE)).json()
    assert cast["landed"], cast
    # Lên cấp giữa chừng không đổi lượt đang câu
    set_level(client, cid, "fishing", 19)
    toggles, ticks = play_well(cast["minigame"])
    clock.advance(cast["bite_in_seconds"] + ticks / cast["minigame"]["tick_hz"] + .5)
    before = client.get("/api/v1/characters/me", headers=headers).json()["character"]
    res = client.post("/api/v1/fishing/reel", headers=headers, json={"session_id": cast["session_id"], "toggles": toggles}).json()
    assert res["caught"], res
    after = res["character"]
    assert after["total"]["exp"] > before["total"]["exp"] and after["exp"] == after["total"]["exp"]
    assert after["skills"]["fishing"]["exp"] > before["skills"]["fishing"]["exp"]
    assert after["skills"]["farming"] == before["skills"]["farming"]


# ---------- Trồng cây ----------
def work_until_tired(client: TestClient, headers: dict, cid: int, clock: FakeClock, level: int) -> int:
    """Cuốc rồi xóa ô, lặp tới khi kiệt sức. Trả về số lượt làm được với 100 thể lực."""
    set_level(client, cid, "farming", level)
    set_vitals(client, cid, stamina=100)
    spot, turns = farm_spot(), 0
    while True:
        # Đồng hồ vitals đứng yên (không hồi thể lực), chỉ xóa thời gian chờ
        vitals_service.cooldowns.reset()
        rate_limiter.reset()
        with client.session_factory() as s:  # type: ignore[attr-defined]
            s.query(FarmPlot).delete()
            s.commit()
        r = client.post("/api/v1/farm/till", headers=headers, json=spot)
        if r.status_code != 200:
            assert r.json()["error_code"] == "EXHAUSTED"
            return turns
        turns += 1


def test_higher_level_works_longer_and_keeps_fractions(player, clock: FakeClock) -> None:
    client, headers, cid = player
    spot = farm_spot()
    place(client, cid, "home", spot["x"], spot["y"])
    novice, skilled = (work_until_tired(client, headers, cid, clock, lv) for lv in (1, 10))
    assert skilled >= novice * 1.25, (novice, skilled)

    # Gieo chỉ tốn 1 thể lực: cấp 5 bớt 0,12 và phần lẻ được giữ, cộng dồn qua nhiều lượt
    set_level(client, cid, "farming", 5)
    set_vitals(client, cid, stamina=100)
    with client.session_factory() as s:  # type: ignore[attr-defined]
        c = s.get(Character, cid)
        for _ in range(3):
            vitals_service.spend(s, c, "plant")
        s.commit()
        assert s.get(vitals_service.CharacterVitals, cid).stamina == pytest.approx(100 - 3 * .88)


def test_server_wait_matches_what_client_is_told(player, clock: FakeClock) -> None:
    client, headers, cid = player
    spot = farm_spot()
    place(client, cid, "home", spot["x"], spot["y"])
    base = get_game_data().actions.cooldowns_seconds["farm_action"]
    for level, faster in ((1, 0), (10, .20), (20, .35)):
        set_level(client, cid, "farming", level)
        clock.advance(2)
        with client.session_factory() as s:  # type: ignore[attr-defined]
            s.query(FarmPlot).delete()
            s.commit()
        work = client.post("/api/v1/farm/till", headers=headers, json=spot).json()["character"]["vitals"]["work"]
        assert work["till"]["seconds"] == pytest.approx(base * (1 - faster), abs=.001)
        assert work["till"]["cost"] == pytest.approx(3 * (1 - benefits("farming", level)["stamina_less"]))
        clock.advance(work["till"]["seconds"] - .01)
        assert client.post("/api/v1/farm/water", headers=headers, json=spot).json()["error_code"] == "COOLDOWN"
        clock.advance(.011)
        assert client.post("/api/v1/farm/water", headers=headers, json=spot).status_code == 200


def test_harvest_raises_total_and_farming_only(player, clock: FakeClock) -> None:
    client, headers, cid = player
    spot = farm_spot()
    place(client, cid, "home", spot["x"], spot["y"])
    with client.session_factory() as s:  # type: ignore[attr-defined]
        crop = get_game_data().crops.crop_by_id()["carrot"]
        now = clock()
        s.add(FarmPlot(character_id=cid, tile_x=spot["tile_x"], tile_y=spot["tile_y"], state="planted", crop_id=crop.id,
                       planted_at=now, growth_minutes=crop.grow_minutes, growth_updated_at=now))
        s.commit()
    before = client.get("/api/v1/characters/me", headers=headers).json()["character"]
    res = client.post("/api/v1/farm/harvest", headers=headers, json=spot).json()
    after = res["character"]
    assert after["skills"]["farming"]["exp"] == crop.exp and after["exp"] > before["exp"]
    assert after["skills"]["fishing"] == before["skills"]["fishing"]


# ---------- Người chơi cũ, hiển thị ----------
def test_old_player_keeps_levels_and_sees_what_is_next(player) -> None:
    client, headers, cid = player
    set_level(client, cid, "total", 12, 34)
    set_level(client, cid, "fishing", 5, 56)
    set_level(client, cid, "farming", 20)
    ch = client.get("/api/v1/characters/me", headers=headers).json()["character"]
    fishing, farming = ch["skills"]["fishing"], ch["skills"]["farming"]
    assert (ch["level"], ch["exp"], fishing["level"], fishing["exp"]) == (12, 34, 5, 56)
    assert {b["id"]: b["percent"] for b in fishing["benefits"]} == {"stamina_less": 12, "bite_faster": 8}
    assert {b["id"]: b["percent"] for b in fishing["next_benefits"]} == {"stamina_less": 14.4, "bite_faster": 9.6}
    assert fishing["next_unlock"] == {"level": 6, "names": ["Cần Carbon", "Mồi Cá Nhỏ", "Mồi Giả Lông Vũ"]}
    assert farming["name"] == "Trồng cây & hoa" and farming["next_benefits"] is None and farming["next_unlock"] is None
    assert [b["percent"] for b in ch["total"]["benefits"]] == [11]
    profile = client.get("/api/v1/profiles/me", headers=headers).json()["profile"]
    assert list(profile["skills"]) == ["fishing", "farming"] and profile["total"]["level"] == 12


def test_levelling_up_lowers_the_next_cost(player, clock: FakeClock) -> None:
    """Chỉ số gửi kèm ngay sau khi lên cấp đã tính theo cấp mới."""
    client, headers, cid = player
    spot = farm_spot()
    place(client, cid, "home", spot["x"], spot["y"])
    set_level(client, cid, "farming", 4, get_game_data().skills.exp_to_next(4) - 1)
    with client.session_factory() as s:  # type: ignore[attr-defined]
        now = clock()
        s.add(FarmPlot(character_id=cid, tile_x=spot["tile_x"], tile_y=spot["tile_y"], state="planted", crop_id="carrot",
                       planted_at=now, growth_minutes=999, growth_updated_at=now))
        add_item(s, cid, "seed_carrot", 1)
        s.commit()
    res = client.post("/api/v1/farm/harvest", headers=headers, json=spot).json()
    assert res["skill"]["leveled_up"] and res["character"]["skills"]["farming"]["level"] == 5
    assert res["character"]["vitals"]["work"]["till"]["cost"] == pytest.approx(3 * .88)
