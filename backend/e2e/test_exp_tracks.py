"""Ba loại kinh nghiệm trên màn hình: HUD, số bay, lên cấp, thẻ trong Túi đồ, tốc độ thao tác."""
from __future__ import annotations

import sqlite3

import pytest

from .test_decor import SHOTS
from .test_wardrobe import move

W = "__game.scene.getScene('World')"
OVERLAP = """(qs) => { const r = qs.map((q) => [q, document.querySelector(q)?.getBoundingClientRect()]).filter(([, b]) => b && b.width && b.height);
  return r.flatMap(([a, p], i) => r.slice(i + 1).filter(([, q]) => p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1).map(([b]) => `${a} đè ${b}`)); }"""


def skills(page, folder, fishing: tuple[int, int], farming: tuple[int, int], total: tuple[int, int]) -> None:
    me = page.evaluate("__game.registry.get('character').id")
    con = sqlite3.connect(folder / "e2e.db", timeout=30)
    with con:
        for code, (level, exp) in (("fishing", fishing), ("farming", farming)):
            con.execute("UPDATE character_skills SET level = ?, exp = ? WHERE character_id = ? AND skill_code = ?", (level, exp, me, code))
        con.execute("UPDATE characters SET level = ?, exp = ? WHERE id = ?", (*total, me))
        con.execute("UPDATE character_vitals SET stamina = 100 WHERE character_id = ?", (me,))
    con.close()


def ripe_plot(page, folder, tile: dict) -> None:
    me = page.evaluate("__game.registry.get('character').id")
    con = sqlite3.connect(folder / "e2e.db", timeout=30)
    with con:
        con.execute("DELETE FROM farm_plots WHERE character_id = ?", (me,))
        con.execute("INSERT INTO farm_plots (character_id, tile_x, tile_y, state, crop_id, growth_minutes, planted_at, growth_updated_at, updated_at)"
                    " VALUES (?, ?, ?, 'planted', 'carrot', 999, datetime('now'), datetime('now'), datetime('now'))", (me, tile["x"], tile["y"]))
    con.close()


@pytest.mark.parametrize("size", [(375, 812), (1280, 720)], ids=lambda s: f"{s[0]}x{s[1]}")
def test_exp_tracks(open_house, folder, size) -> None:
    SHOTS.mkdir(exist_ok=True)
    tag = f"{size[0]}x{size[1]}"
    page = open_house(*size, touch=size[0] < 700)
    tile = page.evaluate("(() => { const r = __game.registry.get('gameData').home.rows; const y = 16; /* luống có sẵn, không phải luống mua thêm */ return { x: r[y].indexOf('F'), y }; })()")
    need = page.evaluate("(() => { const c = __game.registry.get('character'); return [c.exp_to_next, c.skills.farming.exp_to_next]; })()")
    # Sát lúc lên cấp: thu hoạch một lần là cả Tổng lẫn Trồng cây lên cấp 2
    skills(page, folder, fishing=(5, 56), farming=(1, need[1] - 1), total=(1, need[0] - 1))
    ripe_plot(page, folder, tile)
    move(page, folder, "home", (tile["x"] + 0.5) * 32, (tile["y"] + 0.5) * 32)
    page.wait_for_timeout(1500)
    assert page.locator(".skill-pill").is_hidden()
    page.evaluate(f"""() => {{ const s = {W}; window.floats = []; const add = s.add.text.bind(s.add);
        s.add.text = (...a) => {{ floats.push(a[2]); return add(...a); }}; }}""")
    page.wait_for_function(f"{W}.findAction()?.kind === 'harvest'")
    assert "⚡1" in page.locator(".action-label").inner_text()
    page.evaluate(f"{W}.doAction()")
    page.locator(".level-up.big").wait_for()
    page.wait_for_timeout(200)
    page.screenshot(path=SHOTS / f"exp-levelup-{tag}.png")
    assert "Lên cấp 2" in page.locator(".level-up.big").inner_text()
    assert "Trồng cây & hoa lên cấp 2" in page.locator(".level-up:not(.big)").inner_text()
    floats = page.evaluate("window.floats")
    assert [f for f in floats if f.startswith("+") and f.endswith("⭐")] and [f for f in floats if f.startswith("+") and f.endswith("🌱")]
    assert not [f for f in floats if "🎣" in f]
    assert page.locator(".skill-pill").is_visible()
    bars = [".hud-card", ".hud-mini", ".hud-pills", ".skill-pill", ".hud-actions", ".minimap-box", ".action-btn", ".action-label", ".chat-wrap", ".level-up.big", ".level-up:not(.big)"]
    assert page.evaluate(OVERLAP, bars) == []
    page.wait_for_timeout(5600)
    assert page.locator(".skill-pill").is_hidden()

    # Thẻ chi tiết trong Túi đồ
    page.evaluate(f"{W}.openBag('levels')")
    page.locator(".track-card").first.wait_for()
    page.wait_for_timeout(300)
    page.screenshot(path=SHOTS / f"exp-cards-{tag}.png")
    cards = page.locator(".track-card").all_inner_texts()
    assert len(cards) == 3
    assert "bớt 12% thể lực · cá cắn nhanh 8%" in cards[1] and "mở Cần Carbon" in cards[1]
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.keyboard.press("Escape")

    # Trang cá nhân, bảng xếp hạng dùng chung tên và biểu tượng
    page.evaluate(f"{W}.hud.el.querySelector('.hud-avatar-btn').click()")
    page.locator(".skill-row").first.wait_for()
    assert [t.split("\n")[0] for t in page.locator(".skill-row").all_inner_texts()] == ["⭐", "🎣", "🌱"]
    page.locator(".skill-row").last.scroll_into_view_if_needed()
    page.screenshot(path=SHOTS / f"exp-profile-{tag}.png")
    page.keyboard.press("Escape")
    page.evaluate(f"{W}.hud.el.querySelector('.hud-more [title=\"Bảng xếp hạng\"]').click()")
    page.locator(".chip-track").first.wait_for()
    assert page.locator(".chip-track").all_inner_texts() == ["⭐ Tổng", "🎣 Câu cá", "🌱 Trồng cây & hoa"]
    page.wait_for_timeout(400)
    page.screenshot(path=SHOTS / f"exp-board-{tag}.png")
    page.keyboard.press("Escape")
    assert page.errors == []


def test_high_level_works_faster_without_refusal(open_house, folder) -> None:
    """Cấp 20 làm liền tay: nhịp đúng số server gửi và server không từ chối lần nào."""
    page = open_house(1280, 720, touch=False)
    rows = page.evaluate("__game.registry.get('gameData').home.rows")
    y = 16  # luống có sẵn, không phải luống mua thêm
    x = rows[y].index("F")
    times = {}
    for level in (1, 20):
        skills(page, folder, fishing=(1, 0), farming=(level, 0), total=(1, 0))
        me = page.evaluate("__game.registry.get('character').id")
        con = sqlite3.connect(folder / "e2e.db", timeout=30)
        with con:
            con.execute("DELETE FROM farm_plots WHERE character_id = ?", (me,))
        con.close()
        move(page, folder, "home", (x + 0.5) * 32, (y + 0.5) * 32)
        page.wait_for_timeout(1000)
        page.evaluate(f"""() => {{ window.refused = []; const s = {W}; const f = s.handleActionError.bind(s); s.handleActionError = (e) => {{ refused.push(e.code); f(e); }}; }}""")
        times[level] = page.evaluate(f"""async ([x, y]) => {{ const s = {W}; const start = performance.now();
            const free = async () => {{ while (s.busy) await new Promise((r) => setTimeout(r, 5)); }};
            await s.runFarm('till', {{ x, y }}); await free();
            for (let i = 0; i < 9; i++) {{ await s.runFarm('water', {{ x, y }}); await free(); }}
            return performance.now() - start; }}""", [x, y])
        # Không nhanh hơn nhịp server cho phép; cấp 20 được nhịp ngắn hơn 35%
        wait = page.evaluate("import('/src/systems/vitals.js').then((m) => m.vitals.current.work.water.seconds)")
        assert wait == (0.4 if level == 1 else 0.26) and times[level] >= wait * 1000 * 9.9
        assert page.evaluate("window.refused") == []
        if level == 20:
            assert "⚡" in page.locator(".action-label").inner_text()
    print(times)
    assert times[20] < times[1], times
    assert page.errors == []


@pytest.mark.parametrize("size", [(375, 812), (1280, 720)], ids=lambda s: f"{s[0]}x{s[1]}")
def test_fishing_pill_and_parcel(open_house, folder, size) -> None:
    """Đang câu thì hiện thanh Câu cá; có thẻ giao hàng cùng lúc cũng không đè nhau."""
    page = open_house(*size, touch=size[0] < 700)
    move(page, folder, "city", 816, 720)
    page.wait_for_timeout(3500)
    page.evaluate(f"""() => {{ {W}.hud.useSkill('fishing');
        {W}.jobChip.set({{ id: 1, job: 'delivery', task: {{ to: 'Kéo Vàng Salon', parcel: 'Gấu bông' }}, expires_at: new Date(Date.now() + 9e4).toISOString() }}); }}""")
    page.wait_for_timeout(300)
    page.screenshot(path=SHOTS / f"exp-fishing-{size[0]}x{size[1]}.png")
    assert page.locator(".skill-pill").is_visible() and page.locator(".job-chip").is_visible()
    assert page.evaluate(OVERLAP, [".hud-card", ".hud-mini", ".hud-pills", ".job-chip", ".skill-pill", ".hud-actions", ".minimap-box"]) == []
    assert page.errors == []
