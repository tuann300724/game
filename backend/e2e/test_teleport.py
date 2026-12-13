"""Nút dịch chuyển: đi cả ba nơi, hiệu ứng, hồi chiêu sau khi tải lại, mất mạng, hai người nhìn thấy nhau."""
from __future__ import annotations

import sqlite3

import pytest

from .test_city import enter, go_to, talk
from .test_decor import SHOTS
from .test_wardrobe import WORLD, move

W = "__game.scene.getScene('World')"
SIZES = pytest.mark.parametrize("size", [(375, 812), (1280, 720)], ids=lambda s: f"{s[0]}x{s[1]}")


def center(page, map_id: str) -> dict:
    return page.evaluate("(m) => { const d = __game.registry.get('gameData'); return { home: d.home, hub: d.world, city: d.city }[m].center; }", map_id)


def reset(page, folder, coins: int = 500) -> None:
    """Bỏ hồi chiêu và đặt số xu (không chờ 20 giây trong kiểm thử)."""
    me = page.evaluate("__game.registry.get('character').id")
    con = sqlite3.connect(folder / "e2e.db", timeout=30)
    with con:
        con.execute("UPDATE characters SET teleported_at = NULL, coins = ? WHERE id = ?", (coins, me))
    con.close()
    page.evaluate("(c) => { const ch = __game.registry.get('character'); ch.teleport_ready_at = null; ch.coins = c; }", coins)


def pick(page, name: str) -> None:
    page.locator(".warp-btn").last.click()
    page.locator(".warp-card, .warp-home").filter(has_text=name).first.click()


def landed(page, map_id: str) -> None:
    page.wait_for_function(f"() => {{ const s = {W}; return s.scene.isActive() && s.world.map_id === '{map_id}' && !s.busy && !s.traveling"
                           " && s.player?.visible && !document.querySelector('.warp-veil'); }", timeout=30000)
    pos, c = page.evaluate(f"{W}.pos"), center(page, map_id)
    assert abs(pos["x"] - c["x"]) <= 64 and abs(pos["y"] - c["y"]) <= 64, (map_id, pos, c)


def walk(page) -> None:
    """Đi bộ ngay sau khi tới: không bị giật về."""
    start = page.evaluate(f"({{ ...{W}.pos }})")
    page.keyboard.down("a")
    page.wait_for_timeout(700)
    page.keyboard.up("a")
    page.wait_for_timeout(500)
    end = page.evaluate(f"({{ ...{W}.pos }})")
    assert end["x"] < start["x"] - 30 and page.locator(".toast").filter(has_text="Máy chủ đã đưa").count() == 0


@SIZES
def test_visit_every_place(open_house, folder, size) -> None:
    SHOTS.mkdir(exist_ok=True)
    tag = f"{size[0]}x{size[1]}"
    page = open_house(*size, touch=size[0] < 700)
    reset(page, folder)
    # Đang ở trong nhà: tự ra ngoài rồi đi
    page.screenshot(path=SHOTS / f"warp-house-{tag}.png")
    pick(page, "Sảnh")
    landed(page, "hub")
    walk(page)
    page.screenshot(path=SHOTS / f"warp-cooldown-{tag}.png")
    assert page.locator(".warp-btn.cooling").count() == 1
    reset(page, folder)
    page.locator(".warp-btn").click()
    page.locator(".warp-card").first.wait_for()
    page.wait_for_timeout(300)
    page.screenshot(path=SHOTS / f"warp-panel-{tag}.png")
    assert page.locator(".warp-card").count() == 3 and page.locator(".warp-card.here").inner_text().count("Bạn đang ở đây") == 1
    page.locator(".warp-card").filter(has_text="Thành phố").click()
    for i in range(5):
        page.wait_for_timeout(120)
        page.screenshot(path=SHOTS / f"warp-fx{i}-{tag}.png")
    landed(page, "city")
    assert page.evaluate("__game.registry.get('character').coins") == 460
    walk(page)
    # Tải lại trang: đúng chỗ, vẫn còn hồi chiêu
    before = page.evaluate(f"({{ ...{W}.pos }})")
    page.wait_for_timeout(1500)
    page.reload()
    page.wait_for_function(WORLD, timeout=60000)
    after = page.evaluate(f"({{ ...{W}.pos }})")
    assert page.evaluate(f"{W}.world.map_id") == "city" and abs(after["x"] - before["x"]) < 40
    assert page.locator(".warp-btn.cooling").count() == 1
    reset(page, folder, coins=0)
    pick(page, "Về nhà")
    landed(page, "home")
    # Thiếu xu
    reset(page, folder, coins=28)
    page.locator(".warp-btn").click()
    card = page.locator(".warp-card").filter(has_text="Thành phố")
    card.wait_for()
    assert card.is_disabled() and "Còn thiếu 12 xu" in card.inner_text()
    assert page.errors == []


@SIZES
def test_button_overlaps_nothing(open_house, folder, size) -> None:
    page = open_house(*size, touch=size[0] < 700)
    move(page, folder, "hub", 1040, 816)
    page.wait_for_timeout(800)
    hit = page.evaluate("""() => {
        const r = (e) => e.getBoundingClientRect();
        const b = r(document.querySelector('.warp-btn'));
        return ['.minimap-box', '.joy-base', '.chat-wrap', '.action-btn', '.hud-mini', '.hud-card', '.hud-menu'].filter((q) => {
            const e = document.querySelector(q); if (!e) return false;
            const o = r(e); return o.width && o.left < b.right && o.right > b.left && o.top < b.bottom && o.bottom > b.top;
        }).concat(b.width >= 44 && b.right <= innerWidth && b.left >= 0 ? [] : ['ngoài màn hình']);
    }""")
    assert hit == []
    # Bản đồ lớn cũng mở được bảng; phím T đóng mở
    if size[0] > 700:
        page.keyboard.press("m")
        page.locator(".map-warp-btn").click()
        page.locator(".warp-card").first.wait_for()
        page.keyboard.press("t")
        page.locator(".warp-panel").wait_for(state="detached")
        page.keyboard.press("t")
        page.locator(".warp-panel").wait_for()
    assert page.errors == []


def test_network_failure_keeps_player(open_house, folder) -> None:
    page = open_house(1280, 720, touch=False)
    move(page, folder, "hub", 1200, 752)
    page.locator(".warp-btn").click()
    page.locator(".warp-card").first.wait_for()
    page.route("**/api/v1/teleport", lambda r: r.abort())
    page.locator(".warp-home").click()
    page.locator(".toast").filter(has_text="vẫn ở chỗ cũ").wait_for()
    page.wait_for_function(f"!document.querySelector('.warp-veil') && {W}.player.visible && !{W}.busy")
    assert page.evaluate(f"[{W}.world.map_id, {W}.pos.x, {W}.pos.y]") == ["hub", 1200, 752]
    walk(page)

    # Server đã dịch chuyển xong nhưng câu trả lời bị mất: vẫn tới nơi
    page.unroute("**/api/v1/teleport")

    def lose_reply(route):
        if route.request.method == "POST":
            route.fetch()
            route.abort()
        else:
            route.continue_()

    page.route("**/api/v1/teleport", lose_reply)
    pick(page, "Về nhà")
    landed(page, "home")
    assert page.errors == []


def test_shop_and_fishing(open_house, folder) -> None:
    page = open_house(1280, 720, touch=False)
    door = page.evaluate("(() => { const b = __game.registry.get('gameData').world.buildings.find((x) => x.name === 'Tạp Hóa Làng'); return [(b.x + b.w / 2) * 32, (b.y + b.h) * 32 + 14]; })()")
    move(page, folder, "hub", *door)
    page.keyboard.press("e")
    page.wait_for_function("__game.scene.isActive('Shop')")
    page.wait_for_timeout(500)
    page.screenshot(path=SHOTS / "warp-shop.png")
    pick(page, "Về nhà")
    landed(page, "home")
    assert page.evaluate("__game.scene.getScenes(true).map((s) => s.scene.key)") == ["World"]
    reset(page, folder)
    # Đang câu cá: nút mờ và nói lý do
    page.evaluate(f"{W}.fishing.update = () => {{}}")
    page.evaluate(f"Object.defineProperty({W}.fishing, 'active', {{ get: () => true, configurable: true }})")
    page.wait_for_timeout(300)
    assert page.locator(".warp-btn.off").count() == 1
    page.locator(".warp-btn").click()
    page.locator(".toast").filter(has_text="Đang câu cá").wait_for()
    assert page.locator(".warp-panel").count() == 0
    page.evaluate(f"delete {W}.fishing.active; delete {W}.fishing.update")
    assert page.errors == []


def test_two_players_see_each_other(open_house, folder) -> None:
    a = open_house(1280, 720, touch=False)
    b = open_house(375, 812)
    move(a, folder, "hub", 1200, 752)
    move(b, folder, "hub", 1100, 816)
    me = a.evaluate("__game.registry.get('character').id")
    seen = f"{W}.remotes.players.has({me})"
    b.wait_for_function(seen)
    b.evaluate(f"""() => {{ const r = {W}.remotes; window.out = 0; const f = r.warpOut.bind(r); r.warpOut = (id) => {{ window.out++; return f(id); }}; }}""")
    reset(a, folder)
    # Về giữa Sảnh: người kia thấy tan rồi hiện lại ở chỗ mới, không chồng lên nhau
    pick(a, "Sảnh")
    b.wait_for_function("window.out === 1")
    b.wait_for_timeout(250)
    b.screenshot(path=SHOTS / "warp-other-out.png")
    landed(a, "hub")
    b.wait_for_function(f"{seen} && {W}.remotes.players.get({me}).sprite.visible")
    pa = a.evaluate(f"({{ ...{W}.pos }})")
    assert b.evaluate(f"(() => {{ const s = {W}.remotes.players.get({me}).sprite; return Math.hypot(s.x - {pa['x']}, s.y - {pa['y']}); }})()") < 4
    reset(a, folder)
    reset(b, folder)
    pick(a, "Thành phố")
    landed(a, "city")
    b.wait_for_function(f"window.out === 2 && !{seen}")
    pick(b, "Thành phố")
    landed(b, "city")
    b.wait_for_function(seen)
    pa, pb = a.evaluate(f"({{ ...{W}.pos }})"), b.evaluate(f"({{ ...{W}.pos }})")
    assert abs(pa["x"] - pb["x"]) + abs(pa["y"] - pb["y"]) >= 24
    a.screenshot(path=SHOTS / "warp-two.png")
    assert a.errors == [] and b.errors == []


def test_reduced_motion(open_house, folder) -> None:
    page = open_house(1280, 720, touch=False)
    page.emulate_media(reduced_motion="reduce")
    reset(page, folder)
    pick(page, "Sảnh")
    landed(page, "hub")
    assert page.errors == []


def test_delivery_blocks_then_cancel(open_house, folder) -> None:
    """Đang giao hàng thì phải hủy việc mới đi được, kể cả khi nhận việc xong đã tải lại trang."""
    page = open_house(375, 812)
    move(page, folder, "city", 800, 320)
    go_to(page, folder, "Bưu Cục Mây")
    enter(page)
    talk(page, "Nhận việc giao hàng")
    page.get_by_role("button", name="Nhận việc", exact=True).click()
    page.wait_for_function(f"{W}.parcel && !__game.scene.isActive('Shop') && !{W}.busy")
    page.wait_for_function("document.querySelector('.warp-btn.off')?.title.includes('Đang giao hàng')")
    page.locator(".warp-btn").click()
    page.locator(".warp-job").wait_for()
    page.wait_for_timeout(300)
    page.screenshot(path=SHOTS / "warp-job.png")
    assert page.locator(".warp-home").is_disabled() and page.locator(".warp-card:disabled").count() == 3
    page.locator(".warp-job button").click()
    page.locator(".modal-backdrop .btn").filter(has_text="Hủy việc").last.click()
    page.wait_for_function("document.querySelector('.warp-home') && !document.querySelector('.warp-job')")
    page.locator(".warp-home").click()
    landed(page, "home")
    assert page.errors == []


def test_tower_decor_and_ride(open_house, folder) -> None:
    page = open_house(1280, 720, touch=False)
    # Đang trang trí nhà: không đi được
    page.evaluate("__game.scene.getScene('House').enterDecor()")
    page.wait_for_function("document.querySelector('.warp-btn.off')?.title.includes('trang trí')")
    page.keyboard.press("t")
    page.locator(".toast").filter(has_text="Đang trang trí").wait_for()
    assert page.locator(".warp-panel").count() == 0
    # Trên Tháp Mây: tự xuống rồi đi
    move(page, folder, "city", 800, 320)
    go_to(page, folder, "Tháp Mây")
    page.wait_for_function(f"{W}.findAction()?.kind === 'tower'")
    page.evaluate(f"{W}.doAction()")
    page.locator(".lift").wait_for(state="detached", timeout=20000)
    page.wait_for_function("__game.scene.isActive('Tower') && !document.querySelector('.shop-bar .warp-btn.off')", timeout=20000)
    page.locator(".shop-bar .warp-btn").click()
    page.locator(".warp-home").click()
    landed(page, "home")
    assert page.evaluate("__game.scene.getScenes(true).map((s) => s.scene.key)") == ["World"]
    # Đang ngồi xe: nút mờ, bấm thì nói lý do
    reset(page, folder)
    page.evaluate(f"{W}.scene.start('Ride', {{ line: 'bus', seconds: 60, to: 'hub', welcome: '' }})")
    page.wait_for_function("__game.scene.isActive('Ride')")
    page.locator(".shop-bar .warp-btn.off").click()
    page.locator(".toast").filter(has_text="Đang ngồi xe").wait_for()
    assert page.errors == []
