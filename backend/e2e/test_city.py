"""Thành phố Mây Xanh trong trình duyệt: giao hàng, pha trà, Tháp Mây, nhà cao tầng không che nhân vật."""
from __future__ import annotations

import pytest
from playwright.sync_api import Page

from .test_decor import SHOTS
from .test_wardrobe import move

W = "__game.scene.getScene('World')"
DOOR = f"""(name) => {{ const w={W}.world; const b=[...w.buildings, ...w.towers].find((b) => b.name === name);
  return [(b.x + b.w / 2) * 32, (b.y + b.h) * 32 + 14]; }}"""


def go_to(page: Page, folder, building: str) -> None:
    x, y = page.evaluate(DOOR, building)
    move(page, folder, "city", x, y)
    page.wait_for_function(f"Math.hypot({W}.pos.x - {x}, {W}.pos.y - {y}) < 8 && !{W}.busy")


def enter(page: Page) -> None:
    page.wait_for_function(f"{W}.findAction()?.kind === 'enter_shop'")
    page.evaluate(f"{W}.doAction()")
    page.wait_for_function("__game.scene.isActive('Shop')")


def talk(page: Page, offer: str) -> None:
    page.evaluate("() => { const s=__game.scene.getScene('Shop'); s.pos.x=160; s.pos.y=170; s.talk(); }")
    page.get_by_role("button", name=offer).click()


@pytest.mark.parametrize(("width", "height"), [(375, 812), (1280, 720)])
def test_delivery(open_house, folder, width: int, height: int) -> None:
    SHOTS.mkdir(exist_ok=True)
    page = open_house(width, height)
    move(page, folder, "city", 800, 320)
    go_to(page, folder, "Bưu Cục Mây")
    enter(page)
    talk(page, "Nhận việc giao hàng")
    page.get_by_role("button", name="Nhận việc", exact=True).wait_for()
    page.wait_for_timeout(3500)
    page.screenshot(path=SHOTS / f"city_job_{width}.png")
    page.get_by_role("button", name="Nhận việc", exact=True).click()
    page.wait_for_function(f"{W}.parcel && !__game.scene.isActive('Shop')")
    chip = page.locator(".job-chip")
    assert chip.is_visible()
    to = page.evaluate(f"{W}.parcel.shift.task.to")
    assert to in chip.inner_text()
    page.wait_for_timeout(1500)
    page.screenshot(path=SHOTS / f"city_parcel_{width}.png")
    coins = page.evaluate(f"{W}.character.coins")
    go_to(page, folder, to)
    page.wait_for_function(f"{W}.findAction()?.kind === 'deliver'")
    page.evaluate(f"{W}.doAction()")
    page.wait_for_function(f"!{W}.parcel")
    assert page.evaluate(f"{W}.character.coins") > coins and not chip.is_visible()
    assert not page.errors


@pytest.mark.parametrize(("width", "height"), [(375, 812), (1280, 720)])
def test_milk_tea(open_house, folder, width: int, height: int) -> None:
    page = open_house(width, height)
    move(page, folder, "city", 800, 320)
    go_to(page, folder, "Tiệm Trà Mây")
    coins = page.evaluate(f"{W}.character.coins")
    enter(page)
    talk(page, "Vào quầy pha trà")
    page.get_by_role("button", name="Nhận việc", exact=True).click()
    page.locator(".tea-counter").wait_for()
    tea = page.evaluate("__game.registry.get('gameData').jobs.milk_tea")
    for i in range(tea["customers"]):
        # Đọc lời khách như người chơi
        said = page.locator(".tea-scene p").inner_text().lower()
        for part, options in (("tea", "teas"), ("topping", "toppings"), ("ice", "ices")):
            want = next(o for o in options_of(tea, options) if o["name"].lower() in said)
            page.locator(f'.tea-pick[data-part="{part}"][data-id="{want["id"]}"]').click()
        if i == 1:
            page.wait_for_timeout(2500)
            page.screenshot(path=SHOTS / f"city_tea_{width}.png")
        page.get_by_role("button", name="Đưa cho khách").click()
    page.wait_for_function(f"{W}.character.coins > {coins}")
    page.get_by_text("4/5 lượt").wait_for()
    assert not page.errors


def options_of(tea: dict, key: str) -> list[dict]:
    """Tên dài trước, để "không topping" không bị nhận nhầm."""
    return sorted(tea[key], key=lambda o: -len(o["name"]))


@pytest.mark.parametrize(("width", "height"), [(375, 812), (1280, 720)])
def test_cloud_tower(open_house, folder, width: int, height: int) -> None:
    page = open_house(width, height)
    move(page, folder, "city", 800, 320)
    go_to(page, folder, "Tháp Mây")
    page.evaluate(f"{W}.env.hour = () => 20.5")
    page.wait_for_function(f"{W}.findAction()?.kind === 'tower'")
    page.evaluate(f"{W}.doAction()")
    page.wait_for_function("__game.scene.isActive('Tower')")
    page.wait_for_timeout(900)
    page.screenshot(path=SHOTS / f"city_lift_{width}.png")
    page.locator(".lift").wait_for(state="detached")
    page.evaluate("() => { const s=__game.scene.getScene('Tower'); s.pos.x = 500; s.facing = 'up'; s.player.setFrame(9); }")
    page.wait_for_timeout(1200)
    page.evaluate("() => __game.scene.getScene('Tower').doAction()")
    page.wait_for_timeout(1300)
    page.screenshot(path=SHOTS / f"city_roof_{width}.png")
    page.evaluate("() => { __game.scene.getScene('World').env.hour = () => 12; }")
    page.wait_for_timeout(1500)
    page.screenshot(path=SHOTS / f"city_roof_day_{width}.png")
    page.get_by_role("button", name="Xuống phố").first.click()
    page.wait_for_function(f"__game.scene.isActive('World') && !{W}.busy")
    assert not page.errors


def test_towers_never_hide_the_player(open_house, folder) -> None:
    """Đứng sau tòa nhà nào thì tòa đó mờ đi."""
    page = open_house(1280, 720)
    for x, y in ((62.5, 18.5), (12.5, 36.5)):
        move(page, folder, "city", x * 32, y * 32)
        page.wait_for_timeout(800)
        hidden = page.evaluate(f"""() => {{ const w={W}; return w.city.facades.filter((f) => w.pos.y < f.img.y && w.pos.y > f.img.y - f.img.height
            && Math.abs(w.pos.x - f.img.x - f.img.width * (0.5 - f.img.originX)) < f.img.width / 2).map((f) => f.img.alpha); }}""")
        assert hidden and max(hidden) < 0.5, (x, y, hidden)
    assert not page.errors


@pytest.mark.parametrize(("width", "height"), [(375, 812), (1280, 720)])
def test_player_stays_visible_across_the_city(open_house, folder, width: int, height: int) -> None:
    """Đi xa chỗ xuất hiện bao nhiêu cũng vẫn thấy nhân vật và bảng tên (cảnh ngoài khung hình mới được ẩn)."""
    page = open_house(width, height)
    move(page, folder, "city", 800, 320)
    for x, y in ((14.5, 24.5), (21, 33), (38.5, 53.5), (74.5, 48.5), (62.5, 24.5)):
        page.evaluate(f"() => {{ {W}.pos = {{ x: {x * 32}, y: {y * 32} }}; }}")
        page.wait_for_timeout(1200)
        seen = page.evaluate(f"""() => {{ const w={W}, v=w.cameras.main.worldView; const ok=(o) => o.visible && o.alpha === 1 && v.contains(o.x, o.y);
            return [ok(w.player), ok(w.nameTag), w.city.statics.some(({{ o }}) => !o.visible)]; }}""")
        assert seen == [True, True, True], (x, y, seen)
    assert not page.errors
