"""Khu vườn: quầy nhập hàng, mở luống, chăm cây bằng dụng cụ, hái cây đột biến."""
from __future__ import annotations

import pytest

from app.services.game_data import get_game_data

from .conftest import serve
from .test_sea import SIZES, Page, W

GARDEN = get_game_data().garden


@pytest.fixture(scope="module")
def garden_server(folder):
    with serve(folder, "garden.db") as url:
        yield url


@pytest.fixture
def player(garden_server, browser, folder):
    pages: list[Page] = []

    def _open(size) -> Page:
        p = Page(browser, garden_server, folder / "garden.db", size)
        pages.append(p)
        p.sql("INSERT INTO character_skills (character_id, skill_code, level, exp) VALUES (?, 'farming', 15, 0)"
              " ON CONFLICT DO UPDATE SET level = excluded.level", p.id)
        return p

    yield _open
    for p in pages:
        assert p.errors == []
        p.ctx.close()


def give(p: Page, **items: int) -> None:
    for code, n in items.items():
        p.sql("INSERT INTO inventory_items (character_id, item_code, quantity, updated_at) VALUES (?, ?, ?, '2026-01-01 00:00:00')"
              " ON CONFLICT DO UPDATE SET quantity = excluded.quantity", p.id, code, n)


def plant(p: Page, tx: int, ty: int, crop: str, grown: float, color: str | None = None, weather: str | None = None, ripe: float = 0) -> None:
    c = get_game_data().crops.crop_by_id()[crop]
    now = "strftime('%Y-%m-%d %H:%M:%S.000000','now')"
    p.sql(f"INSERT INTO farm_plots (character_id, tile_x, tile_y, state, crop_id, planted_at, wet_until, growth_minutes, growth_updated_at, color, weather_mut,"
          f" roll, mutated_at, ripe_minutes, updated_at) VALUES (?, ?, ?, 'planted', ?, {now}, strftime('%Y-%m-%d %H:%M:%S.000000','now','+3 hours'), ?, {now}, ?, ?, 7, {now}, ?, {now})",
          p.id, tx, ty, crop, c.grow_minutes * grown, color, weather, ripe)


@SIZES
def test_stall(player, size) -> None:
    p = player(size)
    give(p, crop_tomato=5, crop_tomato__rainbow__starry=1, crop_corn__gold=2)
    p.go("home", GARDEN.stall.x, GARDEN.stall.y + 1)
    page = p.page
    page.wait_for_function(f"{W}.currentAction?.kind === 'garden'")
    p.shot("garden-stall")
    page.evaluate(f"{W}.doAction()")
    page.get_by_role("button", name="Mua 1 Cà rốt").wait_for()
    assert page.locator(".garden-restock b").inner_text() != ""
    p.shot("garden-seeds")
    before = page.evaluate(f"{W}.character.coins")
    page.get_by_role("button", name="Mua 1 Cà rốt").click()
    page.get_by_text("Đã mua 1 Hạt cà rốt").wait_for()
    assert page.evaluate(f"{W}.character.coins") == before - 20
    page.get_by_role("tab", name="Dụng cụ").click()
    p.shot("garden-gear")
    page.get_by_role("tab", name="Đột biến").click()
    p.shot("garden-book")
    assert page.locator(".mut-card").count() == 9 and "[object" not in page.locator(".garden").inner_text()
    page.get_by_role("tab", name="Bán").click()
    p.shot("garden-sell")
    assert page.locator(".garden-card").count() == 3
    page.get_by_role("button", name="Bán hết").click()
    page.get_by_text("Chưa có nông sản nào").wait_for()
    page.wait_for_timeout(400)
    page.get_by_role("tab", name="Mở đất").click()
    page.get_by_role("button", name="Mở Luống phía bắc").click()
    page.get_by_text("Đã mở luống phía bắc").wait_for()
    assert page.evaluate(f"{W}.farm.beds") == 1 and page.locator(".gear-using").count() == 1
    assert page.evaluate("(() => { const b = document.querySelector('.modal-body'); return b.scrollWidth <= b.clientWidth + 1; })()")
    p.shot("garden-land")


@SIZES
def test_fruit_gets_huge(player, size) -> None:
    """Cùng một loại cây, để càng lâu càng to; đi ra sau trái to thì trái mờ đi."""
    p = player(size)
    for i, (crop, part) in enumerate([("tomato", 0), ("tomato", 0.5), ("tomato", 1), ("pumpkin", 1), ("corn", 1), ("watermelon", 1)]):
        full = GARDEN.size.full_minutes(get_game_data().crops.crop_by_id()[crop].grow_minutes)
        plant(p, 26 + i * 2, 18, crop, 1, "gold" if i == 3 else None, None, full * part)
    p.go("home", 33, 19)
    page = p.page
    page.wait_for_function(f"{W}.farm.ready")
    page.wait_for_timeout(1200)
    heights = page.evaluate(f"[26, 28, 30].map((x) => {W}.farm.sprites.get(`${{x}},18`).crop.displayHeight)")
    assert heights[0] < heights[1] < heights[2] and heights[2] / heights[0] <= 3.1
    man = page.evaluate(f"{W}.player.displayHeight")
    assert heights[2] < man * 3
    p.shot("garden-huge")
    p.go("home", 30, 17)
    page.wait_for_function(f"{W}.farm.ready && {W}.farm.sprites.get('30,18').crop.alpha < 0.6")
    p.shot("garden-behind")


@SIZES
def test_garden_life(player, size) -> None:
    p = player(size)
    give(p, gear_fertilizer=2, gear_sprinkler=1, gear_weather_vane=1, gear_gold_spray=1)
    crops = [c.id for c in get_game_data().crops.crops][-13:]
    for i, crop in enumerate(crops):
        plant(p, 25 + i, 18, crop, 1)
        plant(p, 25 + i, 16, crop, [0.1, 0.45, 0.8][i % 3])
        plant(p, 25 + i, 20, crop, 1, [None, "gold", "rainbow"][i % 3], [None, "dewy", "frosty", "starry", "shocked"][i % 5])
    p.go("home", 31, 18.9)
    page = p.page
    page.wait_for_function(f"{W}.farm.ready")
    page.wait_for_timeout(1500)
    p.shot("garden-plants")
    # Luống chưa mở: thấy giá ngay trên nút
    p.go("home", 31, 14.9)
    page.evaluate(f"{W}.facing = 'up'")
    page.wait_for_function(f"{W}.currentAction?.kind === 'expand'")
    p.shot("garden-locked")
    page.evaluate(f"void {W}.doAction()")  # không chờ: còn phải bấm hộp xác nhận
    page.get_by_role("button", name="Mở đất").click()
    page.wait_for_function(f"{W}.farm.beds === 1")
    # Cây đang lớn: bảng chăm cây, bón phân thì lớn vọt
    p.go("home", 25, 15.4)
    page.wait_for_function(f"{W}.farm.ready")
    page.evaluate(f"{W}.facing = 'down'")
    page.wait_for_function(f"{W}.currentAction?.kind === 'care'")
    page.evaluate(f"{W}.doAction()")
    page.locator(".plant-panel").wait_for()
    p.shot("garden-care")
    was = page.evaluate(f"{W}.farm.get(25, 16).progress")
    page.locator(".plant-gear", has_text="Phân Bón").click()
    page.wait_for_function(f"{W}.farm.get(25, 16).progress > {was} + 0.25")
    page.wait_for_function(f"!{W}.busy")
    page.evaluate(f"{W}.useGear({{x: 26, y: 16}}, 'sprinkler')")
    page.wait_for_function(f"{W}.farm.devices.size === 1 && {W}.farm.get(25, 16).boosted && !{W}.busy")
    page.evaluate(f"{W}.useGear({{x: 25, y: 16}}, 'weather_vane')")
    page.wait_for_function(f"{W}.farm.devices.size === 2 && {W}.farm.get(25, 16).lucky")
    page.wait_for_timeout(1200)
    p.shot("garden-devices")
    # Hái cây Vàng
    p.go("home", 26, 20.6)
    page.wait_for_function(f"{W}.farm.ready")
    page.evaluate(f"{W}.facing = 'up'")
    page.wait_for_function(f"{W}.currentAction?.kind === 'harvest' && {W}.currentAction.tile.x === 26")
    page.evaluate(f"{W}.doAction()")
    page.get_by_text("Bán được").wait_for()
    assert any("__gold__" in i["item_code"] for i in page.evaluate(f"{W}.items"))
