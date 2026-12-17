"""Giai đoạn 8A trên trình duyệt: đầm, cảng, chọn vùng biển, lái thuyền, thả neo, câu, bão, vào lại đúng chỗ."""
from __future__ import annotations

import json
import secrets
import shutil
import sqlite3
from pathlib import Path

import pytest

from .conftest import BACKEND, serve
from .test_decor import SHOTS

DATA = BACKEND.parent / "data"
W = "__game.scene.getScene('World')"
SIZES = pytest.mark.parametrize("size", [(375, 812), (812, 375), (1280, 720)], ids=lambda s: f"{s[0]}x{s[1]}")


def sea_data(folder: Path, name: str, state: str) -> Path:
    """Bản sao data/ mà kiểu thời tiết nào cũng ra cùng một trạng thái biển, để kiểm thử không phụ thuộc trời thật."""
    copy = folder / f"data_{name}"
    shutil.copytree(DATA, copy)
    sea = json.loads((copy / "sea.json").read_text(encoding="utf-8"))
    sea["weather"]["variants"] = dict.fromkeys(sea["weather"]["variants"], state)
    (copy / "sea.json").write_text(json.dumps(sea, ensure_ascii=False), encoding="utf-8")
    return copy


@pytest.fixture(scope="module")
def calm_server(folder):
    with serve(folder, "calm.db", DATA_DIR=str(sea_data(folder, "calm", "calm"))) as url:
        yield url


@pytest.fixture(scope="module")
def storm_server(folder):
    with serve(folder, "storm.db", DATA_DIR=str(sea_data(folder, "storm", "storm"))) as url:
        yield url


class Page:
    def __init__(self, browser, url: str, db: Path, size: tuple[int, int]) -> None:
        touch = min(size) < 500
        self.ctx = browser.new_context(viewport={"width": size[0], "height": size[1]}, has_touch=touch, is_mobile=touch)
        self.page = self.ctx.new_page()
        self.db, self.name, self.tag = db, f"bien{secrets.token_hex(4)}", f"{size[0]}x{size[1]}"
        self.errors: list[str] = []
        self.page.on("pageerror", lambda e: self.errors.append(str(e)))
        self.page.goto(url)
        self.id = self.page.evaluate("""async ([name, pw]) => {
            const c = await import('/src/api/client.js');
            const r = await c.request('POST', '/auth/register', { username: name, password: pw });
            c.setToken(r.access_token);
            const { character } = await c.request('POST', '/characters', { name, hair_color: '#5b4636', shirt_color: '#ffb3c7' });
            localStorage.setItem(`dkb_tutorial_${character.id}`, '1');
            localStorage.setItem('dkb_chat_collapsed', '1');
            return character.id;
        }""", [self.name, secrets.token_urlsafe(12) + "aA1"])

    def sql(self, query: str, *args) -> list:
        con = sqlite3.connect(self.db, timeout=30)
        with con:
            rows = con.execute(query, args).fetchall()
        con.close()
        return rows

    def go(self, map_id: str, tx: float, ty: float) -> None:
        """Đặt thẳng nhân vật vào chỗ cần thử rồi tải lại trang."""
        self.page.goto("about:blank")
        self.page.wait_for_timeout(300)
        self.sql("UPDATE characters SET map_id=?, pos_x=?, pos_y=?, coins=9000 WHERE id=?", map_id, tx * 32 + 16, ty * 32 + 16, self.id)
        self.page.go_back()
        self.ready(map_id)

    def ready(self, map_id: str) -> None:
        self.page.wait_for_function(f"window.__game?.scene.isActive('World') && {W}.player?.active && {W}.world.map_id === '{map_id}' && {W}.env.ready", timeout=60000)

    def shot(self, name: str) -> None:
        self.page.evaluate("document.querySelectorAll('.toast').forEach((t) => t.remove())")
        self.page.wait_for_timeout(700)
        self.page.screenshot(path=str(SHOTS / f"{name}-{self.tag}.png"))

    def boxes(self, *selectors: str) -> dict:
        return {s: self.page.locator(s).first.bounding_box() for s in selectors if self.page.locator(s).first.is_visible()}


@pytest.fixture()
def opened():
    pages: list[Page] = []
    yield pages
    for p in pages:
        p.ctx.close()


def apart(boxes: dict) -> None:
    """Không khung nào đè lên khung nào."""
    items = list(boxes.items())
    for i, (na, a) in enumerate(items):
        for nb, b in items[i + 1:]:
            hit = min(a["x"] + a["width"], b["x"] + b["width"]) - max(a["x"], b["x"]) > 1 and \
                min(a["y"] + a["height"], b["y"] + b["height"]) - max(a["y"], b["y"]) > 1
            assert not hit, (na, a, nb, b)


@SIZES
def test_marsh(calm_server, browser, folder, opened, size) -> None:
    p = Page(browser, calm_server, folder / "calm.db", size)
    opened.append(p)
    p.go("marsh", 8, 25)
    p.page.wait_for_function(f"{W}.npcs.nearest({W}.pos)")
    p.shot("marsh-pier")
    p.go("marsh", 31, 20)
    p.shot("marsh-heart")
    p.go("marsh", 15, 29)
    assert p.page.evaluate(f"{W}.findAction().kind") == "fish"
    p.shot("marsh-lotus")
    # Lội xuống ao sen: đi chậm, chìm nửa chân; nước sâu thì không vào được
    p.go("marsh", 12, 31)
    p.page.wait_for_function(f"{W}.wading === true")
    assert p.page.evaluate(f"{W}.grid.tileAt({W}.pos.x, {W}.pos.y).speed") < 1
    assert p.page.evaluate(f"{W}.grid.isWalkable(24 * 32 + 16, 18 * 32 + 16)") is False
    p.shot("marsh-wade")
    p.go("marsh", 42, 16)
    p.shot("marsh-market")
    assert p.errors == []


@SIZES
def test_harbor_to_sea_and_back(calm_server, browser, folder, opened, size) -> None:
    p = Page(browser, calm_server, folder / "calm.db", size)
    opened.append(p)
    page = p.page
    p.go("harbor", 50, 23)
    p.shot("harbor-light")
    p.go("harbor", 23, 18)
    assert page.evaluate(f"{W}.findAction().kind") == "sea_office"
    p.shot("harbor")
    page.evaluate(f"{W}.doAction()")
    page.locator(".sea-chart").wait_for()
    assert page.locator(".sea-zone").count() == 4 and page.locator(".sea-zone.locked").count() == 3
    for box in (page.locator(".sea-zone").nth(i).bounding_box() for i in range(4)):
        assert box["width"] >= 44 and box["height"] >= 44
    apart({f"zone{i}": page.locator(".sea-zone").nth(i).bounding_box() for i in range(4)})
    p.shot("sea-panel")
    # Vùng chưa mở: có khóa, không nhổ neo được
    page.locator(".sea-zone.locked").first.click()
    assert page.locator(".sea-start").is_disabled()
    p.shot("sea-locked")
    page.locator(".sea-zone").filter(has_text="Ven Bờ").click()
    page.locator(".sea-start").click()
    p.ready("sea_shore")
    page.locator(".trip-bar").wait_for()
    page.wait_for_function(f"{W}.sea?.trip && {W}.sea.boat")
    p.shot("sea-sail")
    for sel in (".trip-btn >> nth=0", ".trip-btn >> nth=1", ".action-btn"):
        box = page.locator(sel).bounding_box()
        assert box["height"] >= 44 and box["width"] >= 44, sel
    apart(p.boxes(".trip-info", ".trip-buttons", ".action-btn", ".hud-mini", ".minimap-box", ".chat-pill"))

    # Chèo thuyền rồi thả neo ở điểm câu; thả neo thì thuyền đứng yên
    start = page.evaluate(f"({{...{W}.pos}})")
    page.keyboard.down("d")
    page.wait_for_timeout(900)
    page.keyboard.up("d")
    moved = page.evaluate(f"({{...{W}.pos}})")
    assert moved["x"] > start["x"] + 25
    page.evaluate(f"{W}.doAction()")
    page.wait_for_function(f"{W}.sea.anchored")
    page.keyboard.down("a")
    page.wait_for_timeout(500)
    page.keyboard.up("a")
    assert page.evaluate(f"{W}.pos.x") == pytest.approx(moved["x"], abs=12)
    assert page.evaluate(f"{W}.findAction().kind") == "fish"
    page.evaluate(f"""() => {{ const s = {W}; s.facing = 'right'; s.holdAction(); setTimeout(() => s.fishing.release(), 350); }}""")
    page.wait_for_function(f"{W}.fishing.state === 'waiting'", timeout=15000)
    p.shot("sea-fish")
    page.evaluate(f"{W}.fishing.cancel()")

    # Tải lại trang giữa chuyến: vẫn trên thuyền, đúng chỗ, neo còn thả
    at = page.evaluate(f"({{...{W}.pos}})")
    page.wait_for_timeout(600)
    page.reload()
    p.ready("sea_shore")
    page.wait_for_function(f"{W}.sea.trip")
    again = page.evaluate(f"({{...{W}.pos}})")
    assert abs(again["x"] - at["x"]) < 40 and page.evaluate(f"{W}.sea.anchored")
    page.locator(".trip-btn").filter(has_text="Về bến").click()
    page.get_by_role("button", name="Về bến", exact=True).last.click()
    p.ready("harbor")
    assert p.errors == []


def test_two_sailors_see_boats(calm_server, browser, folder, opened) -> None:
    for _ in range(2):
        p = Page(browser, calm_server, folder / "calm.db", (1280, 720))
        opened.append(p)
        p.go("harbor", 23, 18)
        p.page.evaluate("""async () => {
            const { api } = await import('/src/api/client.js');
            const w = __game.scene.getScene('World');
            const res = await api.startTrip(w.posPayload(), 'sea_shore', 'rowboat', 'small');
            __game.registry.set('character', res.character);
            w.scene.restart({});
        }""")
        p.ready("sea_shore")
    a, b = (p.page for p in opened)
    for page in (a, b):
        page.wait_for_function(f"{W}.remotes.count === 1 && [...{W}.remotes.players.values()][0].boat")
    b.keyboard.down("d")
    b.wait_for_timeout(1500)
    b.keyboard.up("d")
    a.wait_for_timeout(800)
    # Thấy cả bạn đứng trên thuyền: nằm giữa lớp sau và mạn trước
    assert a.evaluate(f"""(() => {{ const p = [...{W}.remotes.players.values()][0], s = p.sprite;
        return s.visible && s.alpha > 0.9 && p.boat.back.depth < s.depth && s.depth < p.boat.front.depth; }})()""")
    opened[0].shot("sea-two-boats")
    # Hết giờ chuyến đi: tự về cảng, có lời báo
    opened[0].sql("UPDATE boat_trips SET ends_at='2020-01-01 00:00:00' WHERE character_id=?", opened[0].id)
    a.evaluate(f"{W}.sea.sync()")
    opened[0].ready("harbor")
    assert opened[0].errors == opened[1].errors == []


@pytest.mark.parametrize("size", [(375, 812), (1280, 720)], ids=lambda s: f"{s[0]}x{s[1]}")
def test_storm(storm_server, browser, folder, opened, size) -> None:
    p = Page(browser, storm_server, folder / "storm.db", size)
    opened.append(p)
    p.go("harbor", 23, 18)
    p.page.evaluate(f"{W}.doAction()")
    p.page.locator(".sea-slot.wave-3").first.wait_for()
    assert p.page.locator(".sea-start").is_disabled() and "bão" in p.page.locator(".form-error").inner_text().lower()
    p.shot("storm-harbor")
    # Đang ngoài khơi thì gặp bão: có cảnh báo đếm ngược
    p.sql("INSERT INTO boat_trips (character_id, zone_id, boat_id, rented, ice_box, cost, status, started_at, ends_at, hold)"
          " VALUES (?, 'sea_shore', 'motorboat', 1, 'small', 0, 'active', strftime('%Y-%m-%d %H:%M:%S.000000','now'),"
          " strftime('%Y-%m-%d %H:%M:%S.000000','now','+9 minutes'), '{\"fish_nuc_song\": 4}')", p.id)
    p.go("sea_shore", 20, 30)
    p.page.locator(".trip-alert.danger").wait_for()
    p.shot("storm-sea")
    p.page.locator(".trip-btn").filter(has_text="Về bến").click()
    p.ready("harbor")
    p.page.wait_for_timeout(500)
    p.go("harbor", 23, 18)
    p.page.evaluate(f"{W}.doAction()")
    p.page.locator(".sea-hold").wait_for()
    p.shot("sea-hold")
    p.page.get_by_role("button", name="Bán hết").click()
    p.page.locator(".sea-hold").wait_for(state="detached")
    assert p.errors == []


def test_ferry_from_village(calm_server, browser, folder, opened) -> None:
    """Mua vé đò ở trạm xe làng, đi qua màn chuyển cảnh rồi xuống ở bến đò của đầm."""
    p = Page(browser, calm_server, folder / "calm.db", (375, 812))
    opened.append(p)
    p.go("hub", 22, 34)
    p.page.wait_for_function(f"{W}.findAction()?.kind === 'station'")
    p.page.evaluate(f"{W}.doAction()")
    p.page.get_by_role("button", name="Mua vé Đò Sương Lam").click()
    p.page.get_by_role("button", name="Lên Đò Sương Lam").click()
    p.page.wait_for_function("__game.scene.isActive('Ride')")
    p.page.wait_for_timeout(1500)
    p.page.screenshot(path=str(SHOTS / "ferry-ride.png"))
    p.ready("marsh")
    assert p.errors == []
