"""Thăm nhà: hai người chơi thật trên hai trình duyệt, từ danh sách bạn bè vào nhà, chat, lên lầu, đóng cửa."""
from __future__ import annotations

import pytest

from .test_decor import SHOTS

H = "__game.scene.getScene('House')"
CALL = "async ([fn, ...args]) => (await import('/src/api/client.js')).api[fn](...args)"


def settled(page, scene: str) -> None:
    page.wait_for_function(f"__game.scene.isActive('{scene}')", timeout=30000)
    if scene == "House":
        page.wait_for_function(f"{H}.ready", timeout=30000)


def say(page, text: str) -> None:
    if page.locator(".chat-pill").is_visible():
        page.locator(".chat-pill").click()
    page.locator(".chat-input").fill(text)
    page.locator(".chat-send").click()


@pytest.mark.parametrize("size", [(375, 812), (1280, 720)], ids=lambda s: f"{s[0]}x{s[1]}")
def test_visit_friend(open_house, size) -> None:
    touch = size[0] < 500
    host, guest = open_house(*size, touch=touch), open_house(*size, touch=touch)
    host_name = host.evaluate("__game.registry.get('character').name")
    guest_name = guest.evaluate("__game.registry.get('character').name")
    guest.evaluate(CALL, ["requestFriend", host_name])
    request_id = host.evaluate(CALL, ["friends"])["incoming"][0]["request_id"]
    host.evaluate(CALL, ["acceptFriend", request_id])

    # Khách: ra ngoài, mở danh sách bạn, bấm Thăm nhà
    guest.evaluate(f"{H}.exit()")
    settled(guest, "World")
    guest.wait_for_function("__game.scene.getScene('World').player && !__game.scene.getScene('World').busy")
    before = guest.evaluate("({ ...__game.scene.getScene('World').pos })")
    guest.evaluate("__game.scene.getScene('World').openFriends()")
    guest.locator(".friend-row").wait_for()
    guest.wait_for_timeout(300)
    guest.screenshot(path=str(SHOTS / f"visit_friends_{size[0]}.png"))
    guest.locator(".friend-row").get_by_text("Thăm nhà").click()
    settled(guest, "House")
    assert guest.evaluate(f"{H}.house.owner_name") == host_name and not guest.evaluate(f"{H}.own")
    host.locator(".toast").filter(has_text=guest_name).wait_for()
    for page in (host, guest):
        page.wait_for_function(f"{H}.remotes.count === 1")

    # Chat hai chiều, thả tim
    say(guest, "Nhà xinh quá")
    host.locator(".chat-wrap").wait_for()
    say(host, "Mời bạn vào chơi")
    guest.locator(".chat-log").filter(has_text="Mời bạn vào chơi").wait_for()
    guest.locator(".house-actions button").filter(has_text="Thích").click()
    guest.locator(".house-actions button").filter(has_text="Đã thích").wait_for()
    guest.wait_for_timeout(300)
    guest.screenshot(path=str(SHOTS / f"visit_guest_{size[0]}.png"))
    host.screenshot(path=str(SHOTS / f"visit_host_{size[0]}.png"))

    # Chủ tắt đèn: khách thấy ngay. Khách lên lầu: đứng ở chân thang tầng trên, chủ nhà không còn thấy ở tầng dưới
    host.evaluate(f"{H}.toggleLights()")
    guest.wait_for_function(f"{H}.house.interior.lights_on === false")
    guest.evaluate(f"{H}.climb(1)")
    guest.wait_for_function(f"{H}.floor === 1 && !{H}.changing")
    assert guest.evaluate(f"{H}.canStand({H}.pos.x, {H}.pos.y, {H}.blockedCells())")
    host.wait_for_function(f"{H}.remotes.count === 0")

    # Chủ đóng cửa: khách về đúng chỗ đứng trước đó, vẫn đi lại bình thường
    host.evaluate(CALL, ["setAccess", "private"])
    settled(guest, "World")
    guest.wait_for_function("__game.scene.getScene('World').player")
    after = guest.evaluate("({ ...__game.scene.getScene('World').pos })")
    assert abs(after["x"] - before["x"]) < 2 and abs(after["y"] - before["y"]) < 2
    guest.evaluate("__game.scene.getScene('World').openFriends()")
    guest.locator(".friend-row").filter(has_text="Đóng cửa").wait_for()
    assert host.errors == [] and guest.errors == []


def test_choose_access(open_house) -> None:
    page = open_house(375, 812)
    page.evaluate(f"{H}.exit()")
    settled(page, "World")
    page.wait_for_function("__game.scene.getScene('World').houses?.lots[0]?.house")
    page.evaluate("(() => { const w = __game.scene.getScene('World'); w.openMyHouse(w.houses.lots[0]); })()")
    chips = page.locator(".house-menu .chip")
    assert chips.filter(has_text="Chỉ bạn bè").get_attribute("aria-pressed") == "true"
    chips.filter(has_text="Công khai").click()
    page.locator(".house-menu .chip.active").filter(has_text="Công khai").wait_for()
    page.screenshot(path=str(SHOTS / "visit_access_375.png"))
    assert page.evaluate(CALL, ["myHouse"])["house"]["access"] == "public"
    assert page.errors == []
