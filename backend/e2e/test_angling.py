"""Giai đoạn 8B: tiệm đồ câu, sổ cá theo khu, giải tuần, căng dây, khoe cá, nhà hàng thu mua."""
from __future__ import annotations

import pytest

from app.services.game_data import get_game_data

from .conftest import serve
from .test_sea import SIZES, Page, W

DATA = get_game_data()


@pytest.fixture(scope="module")
def server8b(folder):
    with serve(folder, "angling.db") as url:
        yield url


@pytest.fixture
def player(server8b, browser, folder):
    pages: list[Page] = []

    def _open(size, skill: int = 15, coins: int = 60_000):
        p = Page(browser, server8b, folder / "angling.db", size)
        pages.append(p)
        p.sql("INSERT INTO character_skills (character_id, skill_code, level, exp) VALUES (?, 'fishing', ?, 0)"
              " ON CONFLICT DO UPDATE SET level = excluded.level", p.id, skill)
        p.coins = coins
        return p

    yield _open
    for p in pages:
        assert p.errors == []
        p.ctx.close()


def door(p: Page, map_id: str, building: str) -> None:
    x, y = DATA.maps[map_id].building_door(building)
    p.go(map_id, (x - 16) / 32, (y - 2) / 32)
    p.sql("UPDATE characters SET coins = ? WHERE id = ?", p.coins, p.id)
    p.page.reload()
    p.ready(map_id)


def give_fish(p: Page, fish: str, kg: float, n: int = 1, hours_ago: int = 0) -> None:
    p.sql("INSERT INTO inventory_items (character_id, item_code, quantity, updated_at) VALUES (?, ?, ?, '2026-01-01 00:00:00')"
          " ON CONFLICT DO UPDATE SET quantity = quantity + excluded.quantity", p.id, f"fish_{fish}", n)
    for _ in range(n):
        p.sql("INSERT INTO fish_catches (character_id, item_code, length, kg, freshness, place, fresh_at, caught_at)"
              " VALUES (?, ?, 40, ?, 1, 'bag', strftime('%Y-%m-%d %H:%M:%S.000000','now', ?), '2026-01-01 00:00:00.000000')", p.id, f"fish_{fish}", kg, f"-{hours_ago} hours")


def open_shop(p: Page, shop: str) -> None:
    p.page.evaluate(f"{W}.openShop({W}.gameData.shops.shops.find((s) => s.id === '{shop}'))")
    p.page.locator(".shop-coins").wait_for()


def fits(p: Page) -> None:
    """Không tràn ngang, nút bấm đủ lớn cho ngón tay."""
    p.page.wait_for_timeout(600)  # bảng đang phóng ra thì số đo còn nhỏ
    assert p.page.evaluate("(() => { const b = document.querySelector('.modal-body'); return b.scrollWidth <= b.clientWidth + 1; })()")
    small = p.page.evaluate("""[...document.querySelectorAll('.modal-body .btn, .modal-body .tab, .modal-body .bag-tab')].filter((b) => b.offsetParent)
        .map((b) => [b.textContent, b.getBoundingClientRect().height]).filter(([, h]) => h < 40)""")
    assert small == []


@SIZES
def test_harbor_gear_shop(player, size) -> None:
    p = player(size)
    p.sql("DELETE FROM shop_stock")  # kho chung cho mọi cỡ màn hình trong bài thử
    give_fish(p, "ngu_xanh", 15.5)
    give_fish(p, "nuc_song", 0.5, 3, hours_ago=5)
    door(p, "harbor", "Tiệm Cần Câu Hải Đăng")
    page = p.page
    open_shop(p, "harbor_rods")
    assert "Ươn" in page.locator(".sell-row", has_text="Cá Nục Sóng").inner_text()
    p.shot("gear-sell")
    page.get_by_role("tab", name="Cần câu").click()
    page.get_by_role("button", name="Mua Cần Thủy Thủ Bạc").click()
    page.get_by_text("Đã mua Cần Thủy Thủ Bạc").wait_for()
    assert page.evaluate(f"{W}.character.gear.rod_level") == 5
    page.wait_for_timeout(600)  # bảng vẽ lại theo hàng còn lại mới nhất
    page.locator(".craft-box").scroll_into_view_if_needed()
    fits(p)
    p.shot("gear-rods")
    page.get_by_role("tab", name="Dây & phao").click()
    page.get_by_role("button", name="Mua Dây Chịu Lực").click()
    page.locator(".gear-card", has_text="Dây Chịu Lực").get_by_text("Đang dùng").wait_for()
    fits(p)
    p.shot("gear-tackle")
    page.get_by_role("tab", name="Đồ đi biển").click()
    page.get_by_role("button", name="Mua Áo phao").wait_for()
    p.shot("gear-other")
    page.get_by_role("tab", name="Mồi câu").click()
    p.shot("gear-bait")
    page.keyboard.press("Escape")
    page.evaluate(f"{W}.openGear()")
    page.locator(".gear-tackle").wait_for()
    p.shot("gear-slot")


@SIZES
def test_fish_book_and_contest(player, size) -> None:
    p = player(size)
    for fish, kg in (("ro_phi_hong", 1.1), ("koi_dao", 3.2), ("rong_ngoc", 9.4), ("ech_ao", 0.4), ("thuy_quai", 25.5)):
        p.sql("INSERT INTO collection_book (character_id, fish_id, count, best_size, best_kg, first_caught_at, last_caught_at)"
              " VALUES (?, ?, 2, 40, ?, '2026-01-01 00:00:00.000000', '2026-01-01 00:00:00.000000')", p.id, fish, kg)
    page = p.page
    p.go("hub", 47, 15)
    page.evaluate(f"{W}.openBook('village')")
    page.locator(".fish-card").first.wait_for()
    assert page.locator(".fish-card:not(.fish-unknown)").count() == 3
    fits(p)
    p.shot("book-village")
    for area in ("Đầm", "Biển Xa"):
        page.locator(".fish-book .bag-tab", has_text=area).first.click()
    p.shot("book-sea")
    page.locator(".bag-tab", has_text="Giải tuần").click()
    page.get_by_role("button", name="Ghi danh").click()
    page.locator(".contest-me").wait_for()
    fits(p)
    p.shot("contest")


@SIZES
def test_restaurant_wishlist(player, size) -> None:
    p = player(size)
    door(p, "hub", "Nhà Hàng Biển")
    wanted = p.page.evaluate("import('/src/api/client.js').then((m) => m.api.shelf('sea_restaurant')).then((s) => s.wanted.map((w) => w.id))")
    give_fish(p, wanted[0], DATA.fish.fish_by_id()[wanted[0]].kg[0], 2)
    p.page.evaluate(f"{W}.doAction()")
    p.page.wait_for_function("__game.scene.isActive('Shop')")
    p.page.evaluate("__game.scene.getScene('Shop').talk()")
    p.page.get_by_role("button", name="Bán cá cho bếp").click()
    p.page.get_by_text("Hôm nay bếp cần").wait_for()
    p.shot("restaurant")
    p.page.locator(".sell-row .btn-primary").click()
    p.page.get_by_text("Bạn chưa có con nào bếp đang cần").wait_for()


FAKE = {
    "legendary": {"fish": {"id": "thuy_quai", "name": "Bé Sóng Ngầm Mộng Mơ", "rarity": "legendary", "rarity_name": "Huyền thoại", "rarity_color": "#e0a52e",
                           "color": "#7f8ce0", "size": 210, "kg": 25.5, "price": 3100, "desc": "Bé thủy quái hay mơ mộng."},
                  "first_time": True, "island_record": True, "contest_best": True},
    "treasure": {"treasure": {"id": "bottle", "name": "Chai Thư", "kind": "item", "color": "#a8dcc8", "desc": "Chai thủy tinh cũ.", "extra": "",
                              "letter": "Gửi người nhặt được: chúc bạn một ngày thật vui!", "price": 60}},
}


@SIZES
@pytest.mark.parametrize("kind", ["legendary", "treasure"])
def test_tension_and_trophy(player, size, kind) -> None:
    """Cá quá sức cần: có thanh căng dây và lời nhắc nhả; câu được thì giơ cá khoe."""
    p = player(size)
    p.go("hub", 47, 15)
    page = p.page
    page.evaluate("""async ([res]) => {
        const { api } = await import('/src/api/client.js');
        const cast = api.fishingCast;
        api.fishingCast = async (...a) => {
            const r = await cast(...a);
            Object.assign(r.minigame, { hold_surge: 0.5, start_progress: 0.6, progress_loss: 0.01, calm_min: 0.1, calm_max: 0.2, surge_min: 20, surge_max: 21 });
            return Object.assign(r, { bite_in_seconds: 1, hint: 'big' });
        };
        api.fishingReel = async () => ({ caught: true, released: false, hold: null, school: null, inventory: [], notifications: [], message: '',
            character: __game.registry.get('character'), ...res });
    }""", [FAKE[kind]])
    page.wait_for_function(f"{W}.currentAction?.kind === 'fish'")
    page.evaluate(f"(() => {{ const s = {W}; s.facing = 'left'; s.holdAction(); setTimeout(() => s.fishing.release(), 500); }})()")
    page.locator(".fm-tension").wait_for(timeout=15000)
    page.keyboard.down("Space")
    page.wait_for_function("document.querySelector('.fm-surge') && parseFloat(document.querySelector('.fm-tension-fill').style.width) > 45")
    page.screenshot(path=str(p_shot(p, f"tension-{kind}")))
    page.keyboard.up("Space")
    page.get_by_role("button", name="Thả cá").click()
    page.wait_for_function(f"{W}.fishing.trophy === true", timeout=15000)
    page.wait_for_timeout(650)
    page.screenshot(path=str(p_shot(p, f"trophy-{kind}")))
    page.locator(".catch-card").wait_for()
    page.wait_for_timeout(300)
    page.screenshot(path=str(p_shot(p, f"catch-{kind}")))
    page.locator(".catch-card .btn-primary").click()
    assert page.evaluate(f"{W}.fishing.state") == "idle"
    page.locator(".catch-popup").wait_for(state="detached")


def p_shot(p: Page, name: str):
    from .test_sea import SHOTS

    return SHOTS / f"{name}-{p.tag}.png"
