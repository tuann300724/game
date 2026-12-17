"""Test quăng cần, độ bền cần câu và mồi câu."""
from __future__ import annotations

import os
import sqlite3
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.models import Character, CharacterRod, CharacterSkill, FishingSession, InventoryItem
from app.services import fishing_service as fs
from app.services.game_data import get_game_data
from app.services.inventory_service import add_item, quantity_of
from app.services.rate_limit import cooldowns, rate_limiter
from tests.conftest import FakeClock, place
from tests.test_gameplay_api import FISH_SHOP, LAKE_SHORE, T, cast_at
from tests.test_islands import make_player

API = "/api/v1"
BACKEND = Path(__file__).resolve().parents[1]


class Angler:
    """Người câu đứng trên cầu giữa hồ ở Sảnh, có 20 giun và Cần Tre mới."""

    def __init__(self, client: TestClient, clock: FakeClock) -> None:
        self.client, self.clock = client, clock
        self.headers, self.cid, _ = make_player(client, "nguoi_cau")
        self.go(LAKE_SHORE)

    def go(self, pos: dict[str, float], map_id: str = "hub") -> None:
        place(self.client, self.cid, map_id, **pos)

    def post(self, path: str, body: dict, wait: float = 5):
        self.clock.advance(wait)
        rate_limiter.reset()
        return self.client.post(f"{API}{path}", headers=self.headers, json=body)

    def cast(self, wait: float = 5, **kw):
        return self.post("/fishing/cast", cast_at(LAKE_SHORE, **kw), wait)

    def shop(self, path: str, **body):
        self.go(FISH_SHOP)
        return self.post(path, {**FISH_SHOP, **body})

    def buy_bait(self, code: str, qty: int):
        return self.shop("/shop/buy", shop_id="fish", item_code=f"bait_{code}", quantity=qty)

    def gear(self) -> dict:
        return self.client.get(f"{API}/characters/me", headers=self.headers).json()["character"]["gear"]

    def set(self, coins: int | None = None, skill: int | None = None, rod: tuple[int, int] | None = None,
            baits: dict[str, int] | None = None, rod_level: int | None = None) -> None:
        with self.client.session_factory() as s:
            c = s.get(Character, self.cid)
            c.coins = c.coins if coins is None else coins
            c.rod_level = c.rod_level if rod_level is None else rod_level
            if skill is not None:
                row = s.get(CharacterSkill, (self.cid, "fishing"))
                row.level = skill
            if rod:
                s.merge(CharacterRod(character_id=self.cid, rod_level=rod[0], durability=rod[1]))
            if baits is not None:
                for i in s.scalars(select(InventoryItem).where(InventoryItem.character_id == self.cid,
                                                               InventoryItem.item_code.like("bait%"))):
                    s.delete(i)
                s.flush()
                for k, n in baits.items():
                    add_item(s, self.cid, f"bait_{k}", n)
            s.commit()

    def durability(self, level: int = 1) -> int:
        with self.client.session_factory() as s:
            return s.get(CharacterRod, (self.cid, level)).durability

    def bait(self, bait_id: str = "worm") -> int:
        with self.client.session_factory() as s:
            return quantity_of(s, self.cid, f"bait_{bait_id}")

    def sessions(self) -> int:
        with self.client.session_factory() as s:
            return s.scalar(select(func.count()).select_from(FishingSession).where(FishingSession.character_id == self.cid))


@pytest.fixture()
def angler(client: TestClient, clock: FakeClock) -> Angler:
    return Angler(client, clock)


# ---------- Điểm rơi ----------
def test_landing_never_exceeds_range() -> None:
    data = get_game_data()
    for rod in data.fish.rods:
        for facing in ("up", "down", "left", "right"):
            last = -1.0
            for p in range(0, 11):
                x, y = fs.landing_spot(data.world, 1040, 688, facing, p / 10, rod.range_tiles)
                far = abs(x - 1040) + abs(y - 688)
                assert last < far <= rod.range_tiles * T + 1e-6
                last = far
    assert [r.range_tiles for r in data.fish.rods] == [3, 4.5, 6, 8, 8, 8]
    # Quá rìa bản đồ thì phao dừng ở rìa (vẫn là biển), không rơi ra hư không
    spot = fs.landing_spot(data.home, 80, 432, "left", 1, 8)
    assert spot[0] == 0 and fs.location_at(data.home, data.fish, *spot) == "sea"


def test_location_is_where_the_bobber_lands(angler: Angler) -> None:
    assert angler.cast().json()["location"] == "lake"
    angler.go({"x": 80, "y": 432}, "home")
    sea = angler.post("/fishing/cast", cast_at({"x": 80, "y": 432}))
    assert sea.json()["location"] == "sea" and sea.json()["spot"] == {"x": 32, "y": 432}


def test_land_costs_nothing(angler: Angler) -> None:
    before = angler.client.get(f"{API}/characters/me", headers=angler.headers).json()["character"]["energy"]
    res = angler.cast(power=0.1).json()  # rơi xuống mặt cầu
    assert res["landed"] is False and "Hụt rồi" in res["message"]
    assert (angler.durability(), angler.bait(), angler.sessions()) == (40, 20, 0)
    assert res["character"]["energy"] >= before


def test_bad_power_is_rejected(angler: Angler) -> None:
    for power in (-0.1, 1.01, 99):
        assert angler.cast(power=power).status_code == 422
    assert angler.cast(facing="sideways").status_code == 422


# ---------- Trừ mồi, độ bền ----------
def test_cast_costs_one_bait_and_one_durability(angler: Angler) -> None:
    assert angler.cast().status_code == 200
    assert (angler.durability(), angler.bait()) == (39, 19)
    gear = angler.gear()  # tải lại trang vẫn đúng
    assert gear["rods"] == [{"level": 1, "durability": 39, "repair_price": 1, "free_repair": False}]
    assert gear["baits"] == {"worm": 19}


def test_resending_same_cast_is_not_charged_twice(angler: Angler) -> None:
    body = cast_at(LAKE_SHORE)
    first = angler.post("/fishing/cast", body).json()
    again = angler.post("/fishing/cast", body, wait=0).json()  # còn trong cooldown vẫn trả đúng phiên cũ
    assert again["session_id"] == first["session_id"] and again["minigame"] == first["minigame"]
    later = angler.post("/fishing/cast", body, wait=1).json()
    assert later["bite_in_seconds"] < first["bite_in_seconds"]
    assert (angler.durability(), angler.bait(), angler.sessions()) == (39, 19, 1)


def test_rapid_casts_are_limited(angler: Angler) -> None:
    assert angler.cast().status_code == 200
    assert angler.cast(wait=0.2).status_code == 429
    assert (angler.durability(), angler.bait()) == (39, 19)


def test_parallel_resends_charge_once(angler: Angler) -> None:
    angler.clock.advance(5)
    body = cast_at(LAKE_SHORE)
    with ThreadPoolExecutor(4) as pool:
        codes = list(pool.map(lambda _: angler.client.post(f"{API}/fishing/cast", headers=angler.headers, json=body).status_code,
                              range(4)))
    assert codes.count(200) >= 1 and all(c in (200, 409, 429) for c in codes)
    assert (angler.durability(), angler.bait(), angler.sessions()) == (39, 19, 1)


# ---------- Từ chối ----------
def test_broken_rod(angler: Angler) -> None:
    angler.set(rod=(1, 1))
    last = angler.cast()
    assert last.status_code == 200 and angler.durability() == 0  # lượt cuối vẫn câu được
    res = angler.cast()
    assert res.status_code == 409 and res.json()["error_code"] == "ROD_BROKEN" and "Tiệm Cá" in res.json()["message"]
    assert angler.bait() == 19


def test_no_bait_and_locked_bait(angler: Angler) -> None:
    assert angler.cast(bait="shrimp").json()["error_code"] == "NO_BAIT"
    assert angler.cast(bait="vàng").json()["error_code"] == "UNKNOWN_BAIT"
    angler.set(baits={"shrimp": 2})
    locked = angler.cast(bait="shrimp").json()
    assert locked["error_code"] == "SKILL_TOO_LOW" and "cấp 4" in locked["message"]
    angler.set(baits={})
    assert angler.cast().json()["error_code"] == "NO_BAIT"
    assert angler.durability() == 40


def test_switches_to_cheapest_bait_left(angler: Angler) -> None:
    angler.set(skill=10, baits={"worm": 1, "sparkle": 5, "dough": 2})
    res = angler.cast().json()
    assert "Bột bánh thơm" in res["notice"] and res["character"]["gear"]["bait"] == "dough"
    angler.set(baits={"dough": 1})
    assert "cuối cùng" in angler.cast(bait="dough").json()["notice"]


# ---------- Ảnh hưởng của đồ ----------
def test_gear_bonus_is_capped() -> None:
    cfg = get_game_data().fish
    baits = cfg.baits_by_id()
    assert fs.rarity_bonus(cfg, 1, baits["worm"], 0.5) == {"rare": 1, "epic": 1, "legendary": 1}
    assert fs.rarity_bonus(cfg, 1, baits["worm"], 0.7)["rare"] == 1
    assert fs.rarity_bonus(cfg, 1, baits["worm"], 0.71)["rare"] == pytest.approx(1.2)
    assert fs.rarity_bonus(cfg, 1, baits["shrimp"], 0) == {"rare": 1.6, "epic": 1.4, "legendary": 1.3}
    assert fs.rarity_bonus(cfg, 4, baits["sparkle"], 1) == {"rare": 4, "epic": 5, "legendary": 6}


def test_bite_is_faster_with_bait_and_perfect_cast(angler: Angler, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(fs.rng, "uniform", lambda a, b: 10.0, raising=False)
    angler.set(skill=10, baits={"worm": 5, "sparkle": 5})
    skill = 1 - 0.16  # cấp câu cá 10: cá cắn nhanh hơn 16%
    assert angler.cast().json()["bite_in_seconds"] == pytest.approx(10 * skill)
    perfect = angler.cast(power=0.95).json()
    assert perfect["perfect"] is True and perfect["bite_in_seconds"] == pytest.approx(8.5 * skill)
    assert angler.cast(power=1.0, bait="sparkle").json()["bite_in_seconds"] == pytest.approx(5.1 * skill, abs=0.01)


def test_session_keeps_gear_used_at_cast(angler: Angler, monkeypatch: pytest.MonkeyPatch) -> None:
    angler.set(skill=10, rod=(4, 130), rod_level=4, baits={"sparkle": 3, "worm": 3})
    seen = {}

    def spy(cfg, location, hour, weather, rod_level, bait=None, power=0, *_):
        seen.update(rod=rod_level, bait=bait.id, power=power)
        return {"ro_phi_hong": 1.0}

    monkeypatch.setattr(fs, "roll_treasure", lambda *a: None)
    monkeypatch.setattr(fs, "fish_probabilities", spy)
    body = angler.cast(bait="sparkle", power=0.3).json()
    assert angler.post("/fishing/equip", {"rod_level": 1, "bait": "worm"}).status_code == 200
    monkeypatch.setattr(fs, "simulate", lambda *a: ("win", 0))
    res = angler.post("/fishing/reel", {"session_id": body["session_id"], "toggles": []}, wait=body["bite_in_seconds"] + 2)
    assert res.json()["caught"] is True, res.text
    assert seen == {"rod": 4, "bait": "sparkle", "power": 0.3}
    assert (angler.durability(4), angler.durability(1)) == (129, 40)


# ---------- Cửa hàng ----------
def test_buy_and_switch_rods(angler: Angler) -> None:
    angler.set(coins=3000, skill=2)
    assert angler.shop("/fishing/rods/buy", level=2).json()["error_code"] == "SKILL_TOO_LOW"
    angler.set(skill=6)
    assert angler.shop("/fishing/rods/buy", level=9).status_code == 404
    res = angler.shop("/fishing/rods/buy", level=2).json()  # mua thẳng loại nào cũng được, mua xong cầm luôn
    assert res["character"]["coins"] == 2200 and res["character"]["gear"]["rod_level"] == 2
    assert angler.shop("/fishing/rods/buy", level=2).json()["error_code"] == "ROD_OWNED"
    assert angler.shop("/fishing/rods/buy", level=3).json()["error_code"] == "NOT_ENOUGH_COINS"
    assert angler.post("/fishing/equip", {"rod_level": 3}).json()["error_code"] == "ROD_NOT_OWNED"
    assert angler.post("/fishing/equip", {"rod_level": 1}).json()["character"]["rod_name"] == "Cần Tre"
    assert [r["level"] for r in angler.gear()["rods"]] == [1, 2]
    angler.go(LAKE_SHORE)
    assert angler.post("/fishing/rods/buy", {**LAKE_SHORE, "level": 3}).json()["error_code"] == "NOT_NEAR_SHOP"


def test_buy_bait(angler: Angler) -> None:
    angler.set(coins=100, baits={})
    assert angler.buy_bait("dough", 1).json()["error_code"] == "SKILL_TOO_LOW"
    res = angler.buy_bait("worm", 10)
    assert res.status_code == 200 and res.json()["character"]["coins"] == 70 and angler.bait() == 10
    assert angler.buy_bait("worm", 99).json()["error_code"] == "NOT_ENOUGH_COINS"
    # Đang hết mồi: mua loại nào thì dùng luôn loại đó
    angler.set(skill=4, baits={})
    assert angler.buy_bait("shrimp", 1).json()["character"]["gear"]["bait"] == "shrimp"
    # Tiệm khác không bán mồi
    assert angler.post("/shop/buy", {**FISH_SHOP, "shop_id": "furniture", "item_code": "bait_worm", "quantity": 1}).status_code == 409


def test_repair(angler: Angler) -> None:
    assert angler.shop("/fishing/rods/repair", level=1).json()["error_code"] == "ROD_FULL"
    assert angler.shop("/fishing/rods/repair", level=2).json()["error_code"] == "ROD_NOT_OWNED"
    angler.set(coins=100, rod=(1, 30))  # mòn 1/4 → trả 1/4 của 20 xu
    assert angler.shop("/fishing/rods/repair", level=1).json()["character"]["coins"] == 95
    angler.set(coins=100, rod=(1, 0))
    assert angler.shop("/fishing/rods/repair", level=1).json()["character"]["coins"] == 80
    assert angler.durability() == 40
    angler.set(coins=10, rod=(2, 0))
    assert angler.shop("/fishing/rods/repair", level=2).json()["error_code"] == "NOT_ENOUGH_COINS"


def test_never_stuck(angler: Angler) -> None:
    angler.set(coins=0, baits={}, rod=(1, 0))
    assert angler.gear()["free_bait"] is True and angler.gear()["rods"][0]["free_repair"] is True
    fixed = angler.shop("/fishing/rods/repair", level=1)
    assert "miễn phí" in fixed.json()["message"] and angler.durability() == 40
    gift = angler.shop("/fishing/bait/free")
    assert gift.status_code == 200 and angler.bait() == 5
    # Trong ngày chỉ một lần
    angler.set(baits={}, rod=(1, 0))
    assert angler.shop("/fishing/bait/free").json()["error_code"] == "FREE_BAIT_TAKEN"
    assert angler.shop("/fishing/rods/repair", level=1).json()["error_code"] == "NOT_ENOUGH_COINS"
    # Hôm sau lại được
    angler.clock.advance(86400)
    assert angler.shop("/fishing/rods/repair", level=1).status_code == 200
    assert angler.shop("/fishing/bait/free").status_code == 200
    # Còn xu hoặc còn mồi thì không được xin
    angler.clock.advance(86400)
    assert angler.shop("/fishing/bait/free").json()["error_code"] == "FREE_BAIT_NOT_NEEDED"
    angler.set(coins=3, baits={})
    assert angler.shop("/fishing/bait/free").json()["error_code"] == "FREE_BAIT_NOT_NEEDED"


def test_new_player_gets_worms_and_bamboo(angler: Angler) -> None:
    assert angler.gear() == {"rod_level": 1, "bait": "worm", "baits": {"worm": 20}, "tackle": [], "free_bait": False,
                             "rods": [{"level": 1, "durability": 40, "repair_price": 0, "free_repair": False}]}


# ---------- Người chơi cũ ----------
def _alembic(db: Path, *args: str) -> None:
    env = {**os.environ, "DATABASE_URL": f"sqlite:///{db.as_posix()}", "PYTHONUTF8": "1"}
    res = subprocess.run([sys.executable, "-m", "alembic", *args], cwd=BACKEND, env=env, capture_output=True, text=True, encoding="utf-8")
    assert res.returncode == 0, res.stderr


def test_migration_of_old_players(tmp_path: Path) -> None:
    db = tmp_path / "old.db"
    _alembic(db, "upgrade", "0019")
    con = sqlite3.connect(db)
    now = "2026-01-01 00:00:00"

    def insert(table: str, **values) -> None:
        """Thêm dòng, tự điền các cột bắt buộc còn lại."""
        for _, name, kind, notnull, default, pk in con.execute(f"PRAGMA table_info({table})").fetchall():
            if notnull and default is None and not pk and name not in values:
                values[name] = now if "DATE" in kind else "x" if "CHAR" in kind else 0
        con.execute(f"INSERT INTO {table} ({', '.join(values)}) VALUES ({', '.join('?' * len(values))})", list(values.values()))

    with con:
        for i, rod in ((1, 1), (2, 3), (3, 4)):
            insert("users", id=i, username=f"u{i}")
            insert("characters", id=i, user_id=i, name=f"n{i}", name_key=f"n{i}", rod_level=rod, level=1)
        insert("fishing_sessions", id="cu", character_id=1, location="lake", rod_level=1, status="active")
    con.close()

    _alembic(db, "upgrade", "head")
    con = sqlite3.connect(db)
    rods = con.execute("SELECT character_id, rod_level, durability FROM character_rods ORDER BY 1, 2").fetchall()
    assert rods == [(1, 1, 40), (2, 1, 40), (2, 2, 60), (2, 3, 90), (3, 1, 40), (3, 2, 60), (3, 3, 90), (3, 4, 130)]
    assert con.execute("SELECT character_id, item_code, quantity FROM inventory_items ORDER BY 1").fetchall() == [
        (i, "bait_worm", 20) for i in (1, 2, 3)]
    assert con.execute("SELECT bait_id FROM characters").fetchall() == [("worm",)] * 3
    assert con.execute("SELECT id, request_id, bait_id FROM fishing_sessions").fetchall() == [("cu", None, None)]
    with con:
        con.execute("UPDATE characters SET rod_level = 1 WHERE id = 2")
    con.close()

    _alembic(db, "check")
    _alembic(db, "downgrade", "0019")
    con = sqlite3.connect(db)
    assert con.execute("SELECT rod_level FROM characters ORDER BY id").fetchall() == [(1,), (3,), (4,)]
    assert con.execute("SELECT COUNT(*) FROM inventory_items").fetchone() == (0,)
    con.close()
