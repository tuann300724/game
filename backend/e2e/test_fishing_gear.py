"""Cần câu và mồi câu: Tiệm Cá, giữ–thả để quăng cần, ô chọn đồ câu."""
from __future__ import annotations

import sqlite3

import pytest

from app.services.game_data import get_game_data

from .test_wardrobe import move

WORLD = "__game.scene.getScene('World')"


@pytest.fixture
def angler(open_house, folder):
    """Người chơi đứng ở Sảnh; set_gear sửa thẳng database trước khi vào."""

    def _open(x: float, y: float, width: int = 1100, height: int = 700, touch: bool = False, coins: int = 500, skill: int = 1,
              baits: dict[str, int] | None = None, rods: dict[int, int] | None = None, rod_level: int = 1):
        page = open_house(width, height, touch=touch)
        me = page.evaluate("__game.registry.get('character').id")
        con = sqlite3.connect(folder / "e2e.db", timeout=30)
        with con:
            con.execute("UPDATE characters SET coins = ?, rod_level = ? WHERE id = ?", (coins, rod_level, me))
            con.execute("INSERT INTO character_skills (character_id, skill_code, level, exp) VALUES (?, 'fishing', ?, 0)"
                        " ON CONFLICT DO UPDATE SET level = excluded.level", (me, skill))
            if baits is not None:
                con.execute("DELETE FROM inventory_items WHERE character_id = ? AND item_code LIKE 'bait%'", (me,))
                con.executemany("INSERT INTO inventory_items (character_id, item_code, quantity, updated_at) VALUES (?, ?, ?, '2026-01-01 00:00:00')",
                                [(me, f"bait_{k}", n) for k, n in baits.items()])
            for level, durability in (rods or {}).items():
                con.execute("INSERT OR REPLACE INTO character_rods (character_id, rod_level, durability) VALUES (?, ?, ?)", (me, level, durability))
        con.close()
        move(page, folder, "hub", x, y)
        page.me = me
        return page

    return _open


@pytest.fixture
def at_shop(angler):
    def _open(**kw):
        door = get_game_data().world.building_door("Tiệm Cá")
        page = angler(door[0], door[1] + 14, **kw)
        page.evaluate(f"(() => {{ const w = {WORLD}; return w.openShop(w.gameData.shops.shops.find((s) => s.sells_rods)); }})()")
        return page

    return _open


def test_shop_tabs(at_shop) -> None:
    page = at_shop(coins=1000, skill=3, rods={1: 10}, width=390, height=844, touch=True)
    page.get_by_role("tab", name="Cần câu").click()
    page.get_by_role("button", name="Mua Cần Sợi Thủy Tinh").click()
    page.get_by_text("Đã mua Cần Sợi Thủy Tinh!").wait_for()
    page.get_by_role("button", name="Dùng Cần Tre").click()
    page.get_by_text("Đang dùng Cần Tre.").wait_for()
    page.wait_for_timeout(500)  # tiệm nghỉ 0,3 giây giữa hai lần giao dịch
    page.get_by_role("tab", name="Mồi câu").click()
    page.get_by_role("button", name="Mua 10 Bột bánh thơm").click()
    page.get_by_text("Đang có 10").wait_for()
    page.get_by_role("button", name="Dùng Bột bánh thơm").click()
    page.get_by_text("Đang dùng Bột bánh thơm.").wait_for()
    page.wait_for_timeout(500)
    page.get_by_role("tab", name="Sửa cần").click()
    page.get_by_role("button", name="Sửa Cần Tre").click()
    page.get_by_text("Đã sửa Cần Tre").wait_for()
    ch = page.evaluate(f"{WORLD}.character")
    assert ch["coins"] == 1000 - 800 - 100 - 15
    assert ch["gear"]["rod_level"] == 1 and ch["gear"]["bait"] == "dough"
    # Không có gì tràn ngang trên điện thoại
    assert page.evaluate("(() => { const b = document.querySelector('.modal-body'); return b.scrollWidth <= b.clientWidth; })()")
    assert page.errors == []


def test_shop_free_help(at_shop) -> None:
    page = at_shop(coins=0, baits={}, rods={1: 0})
    page.get_by_role("tab", name="Mồi câu").click()
    page.get_by_role("button", name="Nhận mồi").click()
    page.get_by_text("Đang có 5").wait_for()
    page.get_by_role("tab", name="Sửa cần").click()
    page.wait_for_timeout(500)
    page.get_by_role("button", name="Sửa Cần Tre miễn phí").click()
    page.get_by_text("Còn nguyên").wait_for()
    assert page.errors == []


# ---------- Giữ–thả ----------
PIER = (47 * 32 + 16, 15 * 32 + 16)  # trên cầu giữa Hồ Ánh Trăng: hai bên là nước, dưới chân là ván
FISHING = f"{WORLD}.fishing"


def wait_state(page, state: str, timeout: int = 15000) -> None:
    page.wait_for_function(f"{FISHING}.state === '{state}'", timeout=timeout)


def ready(page) -> None:
    page.wait_for_function(f"{WORLD}.currentAction?.kind === 'fish'")
    page.evaluate(f"{WORLD}.facing = 'left'")


def wait_power(page, low: float, high: float) -> None:
    """Ghim thanh lực khi nó chạy vào khoảng mong muốn để máy chậm vẫn thả đúng lúc."""
    page.wait_for_function(f"""(() => {{
        const f = {FISHING}, p = f.power;
        if (p < {low} || p > {high}) return false;
        Object.defineProperty(f, 'power', {{ configurable: true, get: () => p }});
        return true;
    }})()""")


def free_power(page) -> None:
    page.evaluate(f"delete {FISHING}.power")


def gear(page) -> dict:
    return page.evaluate(f"{WORLD}.character.gear")


def test_keyboard_cast_costs_bait_and_durability(angler) -> None:
    page = angler(*PIER)
    ready(page)
    page.keyboard.down("e")
    wait_state(page, "charging")
    spot = page.evaluate(f"[0, 0.25, 0.5, 1].map((p) => {FISHING}.aim(p)).map((a) => [a.x, a.ok])")
    assert [round(PIER[0] - x) for x, _ in spot] == [0, 24, 48, 96]  # Cần Tre: xa nhất 3 ô
    assert [ok for _, ok in spot] == [False, True, True, True]
    wait_power(page, 0.4, 0.85)
    page.keyboard.up("e")
    free_power(page)
    wait_state(page, "waiting")
    g = gear(page)
    assert g["baits"] == {"worm": 19} and g["rods"][0]["durability"] == 39
    # Tải lại trang vẫn đúng
    page.reload()
    page.wait_for_function(f"window.__game?.scene.isActive('World') && {WORLD}.character", timeout=60000)
    assert gear(page)["baits"] == {"worm": 19} and gear(page)["rods"][0]["durability"] == 39
    assert page.errors == []


def test_land_and_cancel_cost_nothing(angler) -> None:
    page = angler(*PIER)
    ready(page)
    # Thả sớm: phao rơi trên ván cầu
    page.keyboard.down(" ")
    wait_state(page, "charging")
    wait_power(page, 0.02, 0.12)
    page.keyboard.up(" ")
    free_power(page)
    page.get_by_text("Hụt rồi!").wait_for()
    wait_state(page, "idle")

    # Esc
    page.keyboard.down("e")
    wait_state(page, "charging")
    page.keyboard.press("Escape")
    assert page.evaluate(f"{FISHING}.state") == "idle"
    page.keyboard.up("e")
    # Chuyển cửa sổ
    page.keyboard.down("e")
    wait_state(page, "charging")
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    assert page.evaluate(f"{FISHING}.state") == "idle"
    page.keyboard.up("e")
    # Kéo chuột ra khỏi nút
    page.wait_for_function(f"{WORLD}.currentAction?.kind === 'fish'")
    box = page.locator(".action-btn").bounding_box()
    page.mouse.move(box["x"] + 30, box["y"] + 30)
    page.mouse.down()
    wait_state(page, "charging")
    page.mouse.move(box["x"] - 120, box["y"] - 120, steps=4)
    assert page.evaluate(f"{FISHING}.state") == "idle"
    page.mouse.up()
    page.wait_for_timeout(600)
    g = gear(page)
    assert g["baits"] == {"worm": 20} and g["rods"][0]["durability"] == 40
    assert page.evaluate(f"{WORLD}.player.angle") == 0
    assert page.errors == []


def test_mouse_hold_casts_and_next_click_reels_in(angler) -> None:
    page = angler(*PIER)
    ready(page)
    box = page.locator(".action-btn").bounding_box()
    page.mouse.move(box["x"] + 35, box["y"] + 35)
    page.mouse.down()
    wait_state(page, "charging")
    wait_power(page, 0.92, 1)
    page.mouse.up()
    free_power(page)
    # Cú click do trình duyệt bắn ra sau khi thả không được thu cần ngay
    wait_state(page, "waiting")
    assert page.evaluate(f"{FISHING}.session.perfect")
    page.wait_for_function(f"{WORLD}.currentAction?.label === 'Thu cần'")
    page.locator(".action-btn").click()
    wait_state(page, "idle")
    assert gear(page)["baits"] == {"worm": 19}  # thu cần sớm không hoàn mồi
    assert page.errors == []


def test_touch_hold(angler) -> None:
    page = angler(*PIER, width=390, height=844, touch=True)
    ready(page)
    box = page.locator(".action-btn").bounding_box()
    at = [{"x": box["x"] + box["width"] / 2, "y": box["y"] + box["height"] / 2}]
    cdp = page.context.new_cdp_session(page)
    page.evaluate("window.__menu = 0; window.addEventListener('contextmenu', (e) => { if (!e.defaultPrevented) window.__menu++; })")
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": at})
    wait_state(page, "charging")
    page.wait_for_timeout(1200)  # giữ lâu
    wait_power(page, 0.4, 0.85)
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    free_power(page)
    wait_state(page, "waiting")
    assert page.evaluate("window.__menu") == 0 and page.evaluate("getSelection().toString()") == ""
    assert gear(page)["baits"] == {"worm": 19}
    assert page.errors == []


def test_refused_without_bait_or_rod(angler) -> None:
    page = angler(*PIER, baits={})
    ready(page)
    page.keyboard.press("e")
    page.get_by_text("Hết mồi rồi!").wait_for()
    assert page.evaluate(f"{FISHING}.state") == "idle"
    assert page.errors == []


# ---------- Ô chọn đồ, cảnh báo, gãy cần ----------
def test_gear_slot_quick_switch(angler) -> None:
    page = angler(*PIER, width=390, height=844, touch=True, skill=4, rods={1: 5, 2: 60}, baits={"worm": 7, "shrimp": 2})
    ready(page)
    slot = page.locator(".gear-slot")
    slot.wait_for()
    assert "warn" in slot.get_attribute("class") and "×7" in slot.inner_text()
    slot.click()
    page.get_by_role("button", name="Cần Sợi Thủy Tinh").click()
    page.wait_for_function(f"{WORLD}.character.gear.rod_level === 2")
    page.get_by_role("button", name="Tép tươi").click()
    page.wait_for_function(f"{WORLD}.character.gear.bait === 'shrimp'")
    page.get_by_role("button", name="Đóng").click()
    page.wait_for_function("document.querySelector('.gear-slot')?.innerText.includes('×2')")
    assert "warn" not in slot.get_attribute("class")
    assert page.errors == []


def test_rod_breaks_after_the_turn(angler) -> None:
    page = angler(*PIER, rods={1: 1}, baits={"worm": 1})
    ready(page)
    page.keyboard.down("e")
    wait_state(page, "charging")
    wait_power(page, 0.5, 0.85)
    page.keyboard.up("e")
    free_power(page)
    wait_state(page, "waiting")
    page.get_by_text("Đây là con Giun đất cuối cùng").wait_for()
    assert gear(page)["rods"][0]["durability"] == 0
    page.keyboard.press("e")  # thu cần: hết lượt thì cần gãy
    page.wait_for_function(f"{FISHING}.split > 0")
    page.get_by_text("Cần Tre gãy mất rồi!").wait_for()
    wait_state(page, "idle")
    page.keyboard.press("e")
    page.get_by_text("Cần Tre gãy mất rồi. Mang tới Tiệm Cá").wait_for()
    assert page.evaluate(f"{FISHING}.state") == "idle"
    assert page.errors == []
