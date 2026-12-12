"""Ao cá: thả cá, cá bơi, tải lại trang vẫn còn, cho ăn, chạm cá."""
from __future__ import annotations

import sqlite3

import pytest

# Đi bộ thật tới một điểm (server kiểm tra quãng đường nên không dịch chuyển được)
WALK = """([x, y]) => new Promise(async (resolve, reject) => {
    const { findPath } = await import('/src/systems/pathfinder.js');
    const s = __game.scene.getScene('World');
    const pts = findPath(s.grid, s.pos.x, s.pos.y, x, y);
    const own = s.moveInput.vector;
    s.moveInput.vector = () => {
        while (pts.length && Math.hypot(pts[0].x - s.pos.x, pts[0].y - s.pos.y) < 5) pts.shift();
        if (!pts.length) { s.moveInput.vector = own; resolve(); return { x: 0, y: 0 }; }
        const d = Math.hypot(pts[0].x - s.pos.x, pts[0].y - s.pos.y);
        return { x: (pts[0].x - s.pos.x) / d, y: (pts[0].y - s.pos.y) / d };
    };
    setTimeout(() => { s.moveInput.vector = own; reject(new Error('đi mãi không tới ' + JSON.stringify(s.pos))); }, 90000);
})"""
WORLD = "window.__game?.scene.isActive('World') && __game.scene.getScene('World').player"


@pytest.fixture
def at_pond(open_house, folder):
    def _open(fish: dict[str, int], width: int = 1100, height: int = 700, touch: bool = False):
        page = open_house(width, height, touch=touch)
        name = page.evaluate("__game.registry.get('character').name")
        con = sqlite3.connect(folder / "e2e.db", timeout=30)
        with con:
            (cid,) = con.execute("SELECT id FROM characters WHERE name = ?", (name,)).fetchone()
            con.executemany("INSERT INTO inventory_items (character_id, item_code, quantity, updated_at) VALUES (?, ?, ?, '2026-01-01 00:00:00')",
                            [(cid, f"fish_{k}", n) for k, n in fish.items()])
            con.execute("UPDATE characters SET pond_level = 4, coins = 50000 WHERE id = ?", (cid,))
        con.close()
        page.evaluate("__game.scene.getScene('House').scene.start('World')")
        page.wait_for_function(WORLD)
        page.evaluate(WALK, [336, 430])
        page.wait_for_function("__game.scene.getScene('World').nearPond")
        return page

    return _open


def pond_count(page) -> int:
    return page.evaluate("__game.scene.getScene('World').pond.entries.size")


def test_release_reload_feed(at_pond):
    page = at_pond({"ro_phi_hong": 2, "koi_dao": 1})
    page.keyboard.press("f")
    page.get_by_role("button", name="Thả Cá Koi Đào").click()
    page.wait_for_function("__game.scene.getScene('World').pond.entries.size === 1")
    page.get_by_role("button", name="Thả Cá Rô Phi Hồng").click()
    page.wait_for_function("__game.scene.getScene('World').pond.entries.size === 2")

    # Tải lại trang: cá vẫn còn và đang bơi
    page.reload()
    page.wait_for_function(WORLD)
    page.wait_for_function("__game.scene.getScene('World').pond.entries.size === 2")
    where = "[...__game.scene.getScene('World').pond.entries.values()].map((e) => [e.swim.x, e.swim.y])"
    before = page.evaluate(where)
    page.wait_for_timeout(2000)
    assert all(a != b for a, b in zip(before, page.evaluate(where)))

    # Cho ăn: thức ăn rơi xuống rồi bị ăn hết
    page.wait_for_function("__game.scene.getScene('World').nearPond")
    page.keyboard.press("f")
    page.get_by_role("button", name="Cho ăn").click()
    page.wait_for_function("__game.scene.getScene('World').pond.foods.length > 0")
    page.wait_for_function("__game.scene.getScene('World').pond.foods.length === 0", timeout=20000)

    # Chạm vào cá: hiện thẻ, đặt tên riêng
    page.evaluate("""() => {
        const s = __game.scene.getScene('World');
        const { swim } = [...s.pond.entries.values()][0];
        const cam = s.cameras.main;
        s.onPondPointer({ x: (swim.x - cam.worldView.x) * cam.zoom, y: (swim.y - cam.worldView.y) * cam.zoom });
    }""")
    page.get_by_label("Tên riêng của cá").fill("Bé Đào")
    page.get_by_role("button", name="Lưu tên").click()
    page.wait_for_function("__game.scene.getScene('World').pond.state.fish.some((f) => f.nickname === 'Bé Đào')")
    page.wait_for_timeout(500)
    page.keyboard.press("f")
    page.get_by_role("button", name="Vớt Bé Đào").click()
    page.wait_for_function("__game.scene.getScene('World').pond.entries.size === 1")
    assert page.errors == []


# Chơi minigame thay người: chạy trước mô phỏng để biết lúc nào cần giữ, rồi giữ/thả bằng phím Space
AUTOPLAY = """() => {
    const ui = document.getElementById('ui-root');
    const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { code: 'Space' }));
    window.__auto = setInterval(() => {
        const zone = document.querySelector('.fm-zone');
        const fish = document.querySelector('.fm-fish');
        if (!zone || !fish) return;
        const z = zone.getBoundingClientRect();
        const f = fish.getBoundingClientRect();
        key(f.top + f.height / 2 < z.top + z.height / 2 ? 'keydown' : 'keyup');
    }, 30);
}"""


def go_fishing(page):
    """Ao nhà không câu được: đi ra bờ biển của đảo."""
    page.evaluate(WALK, [80, 432])
    page.wait_for_function("__game.scene.getScene('World').currentAction?.kind === 'fish'")
    page.evaluate("__game.scene.getScene('World').facing = 'left'")


def hold_cast(page):
    """Giữ E rồi thả lúc thanh lực ở khoảng giữa."""
    page.keyboard.down("e")
    page.wait_for_function("__game.scene.getScene('World').fishing.state === 'charging'")
    page.wait_for_function("""(() => {
        const f = __game.scene.getScene('World').fishing, p = f.power;
        if (p < 0.5 || p > 0.85) return false;
        Object.defineProperty(f, 'power', { configurable: true, get: () => p });
        return true;
    })()""")
    page.keyboard.up("e")
    page.evaluate("delete __game.scene.getScene('World').fishing.power")


def test_home_pond_is_not_for_fishing(at_pond):
    page = at_pond({})
    assert page.locator(".action-label").inner_text() == "Ao cá"
    page.keyboard.press("e")
    page.wait_for_selector(".pond-panel")
    assert not page.evaluate("__game.scene.getScene('World').fishing.active")
    assert page.errors == []


def test_catch_then_release_into_pond(at_pond):
    page = at_pond({})
    go_fishing(page)
    page.evaluate(AUTOPLAY)
    for _ in range(6):  # cá có thể sổng: câu lại
        hold_cast(page)
        page.wait_for_function("!__game.scene.getScene('World').fishing.active", timeout=60000)
        if page.locator(".catch-popup").count():
            break
        page.wait_for_timeout(1500)
    page.get_by_role("button", name="Thả vào ao").click()
    page.wait_for_function("__game.scene.getScene('World').pond.entries.size === 1")
    page.wait_for_function("!document.querySelector('.catch-popup')")
    assert page.errors == []


def test_lost_fish(at_pond):
    page = at_pond({})
    go_fishing(page)
    hold_cast(page)
    page.wait_for_selector(".fm-overlay", timeout=30000)
    page.get_by_role("button", name="Thả cá").click()
    page.wait_for_function("!__game.scene.getScene('World').fishing.active", timeout=15000)
    assert page.locator(".catch-popup").count() == 0
    assert page.evaluate("__game.scene.getScene('World').player.angle") == 0
    assert page.errors == []
