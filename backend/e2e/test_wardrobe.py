"""Quần áo là vật dụng: chạm để mặc khi ở nhà, ra ngoài thì khóa; tóc chỉ đổi ở salon."""
from __future__ import annotations

import sqlite3

import pytest

from app.services.game_data import get_game_data

from .test_decor import SHOTS

WORLD = "window.__game?.scene.isActive('World') && __game.scene.getScene('World').player"


def move(page, folder, map_id: str, x: float, y: float) -> None:
    """Chuyển nhân vật sang bản đồ khác rồi vào lại game."""
    me = page.evaluate("__game.registry.get('character').id")
    page.goto("about:blank")
    page.wait_for_timeout(1500)  # server ghi vị trí lúc ngắt kết nối xong rồi mới đổi
    con = sqlite3.connect(folder / "e2e.db", timeout=30)
    with con:
        con.execute("UPDATE characters SET map_id = ?, pos_x = ?, pos_y = ? WHERE id = ?", (map_id, x, y, me))
    con.close()
    page.go_back()
    page.wait_for_function(WORLD, timeout=60000)
    page.wait_for_timeout(1000)


@pytest.mark.parametrize("size", [(390, 844), (1280, 720)], ids=lambda s: f"{s[0]}x{s[1]}")
def test_change_clothes_and_hair(open_house, folder, size) -> None:
    SHOTS.mkdir(exist_ok=True)
    tag = f"{size[0]}x{size[1]}"
    page = open_house(*size, touch=size[0] < 700)
    me = page.evaluate("__game.registry.get('character').id")
    con = sqlite3.connect(folder / "e2e.db", timeout=30)
    with con:
        con.executemany("INSERT INTO wardrobe_items (character_id, item_code, acquired_at) VALUES (?, ?, '2026-01-01 00:00:00')",
                        [(me, c) for c in ("outfit:puffer", "outfit:jumpsuit", "headwear:beanie", "hair_style:wavy", "hair_color:silver")])
    con.close()
    card = lambda code: page.locator(f'[data-wear="{code}"]')  # noqa: E731
    char = lambda: page.evaluate("__game.registry.get('character')")  # noqa: E731

    # Đứng cạnh tủ quần áo trong nhà
    label = page.evaluate("""async () => {
        const s = __game.scene.getScene('House');
        const spec = Object.values(s.work.placed).find((p) => s.catalog[p.furniture_id].interact === 'wardrobe');
        s.floor = spec.floor;
        s.pos = { x: (spec.x + 1) * 32, y: (spec.y + 1.5) * 32 };
        const a = s.findAction();
        s.doAction();
        return a.label;
    }""")
    assert label == "Thay đồ"
    card("outfit:puffer").click()
    page.wait_for_function("__game.registry.get('character').outfit === 'puffer'")
    card("headwear:beanie").click()
    page.wait_for_function("__game.registry.get('character').look.headwear === 'beanie'")
    page.wait_for_timeout(300)
    page.screenshot(path=SHOTS / f"wardrobe-house-{tag}.png")
    card("headwear:beanie").click()  # chạm lại là cởi
    page.wait_for_function("__game.registry.get('character').look.headwear === 'none'")
    assert page.locator('[data-wear^="hair"]').count() == 0

    # Trên đảo: mặc từ túi đồ
    page.reload()
    page.wait_for_function(WORLD, timeout=60000)
    bag = "__game.scene.getScene('World').openBag()"
    page.evaluate(bag)
    page.get_by_role("tab", name="Quần áo").click()
    card("outfit:jumpsuit").click()
    page.wait_for_function("__game.registry.get('character').outfit === 'jumpsuit'")
    page.wait_for_timeout(300)
    page.screenshot(path=SHOTS / f"wardrobe-bag-{tag}.png")

    # Ra thành phố: quần áo khóa, tóc đổi ở salon
    door = get_game_data().city.building_door("Kéo Vàng Salon")
    move(page, folder, "city", door[0], door[1] + 14)
    page.evaluate(bag)
    page.get_by_role("tab", name="Quần áo").click()
    page.locator(".wardrobe-away").wait_for()
    assert card("outfit:puffer").is_disabled()
    page.screenshot(path=SHOTS / f"wardrobe-away-{tag}.png")
    page.keyboard.press("Escape")
    page.evaluate("""() => {
        const w = __game.scene.getScene('World');
        const shop = w.gameData.shops.shops.find((s) => s.salon);
        w.enterShop({ building: w.world.buildings.find((b) => b.name === shop.building), shop });
        w.openStore(shop);
    }""")
    # Kiểu tóc chia nam, nữ; nhuộm chung; chọn màu mới thì thay màu cũ
    names = lambda: page.locator(".shop-list .shop-name").all_inner_texts()  # noqa: E731
    page.get_by_role("tab", name="Tóc nam").click()
    assert "Undercut" in names() and "Tóc bob" not in names()
    page.get_by_role("tab", name="Tóc nữ").click()
    assert "Tóc bob" in names() and "Undercut" not in names()
    page.screenshot(path=SHOTS / f"salon-female-{tag}.png")
    page.get_by_role("tab", name="Nhuộm tóc").click()
    for color in ("đen tuyền", "nâu đỏ"):
        page.get_by_role("button", name=f"Chọn: Nhuộm màu {color}", exact=True).click()
        page.locator(".store-basket li").filter(has_text=color).wait_for()
    assert page.locator(".store-basket li").count() == 1
    page.wait_for_timeout(300)
    page.screenshot(path=SHOTS / f"salon-dye-{tag}.png")
    page.get_by_role("button", name="Bỏ chọn hết").click()
    page.get_by_role("tab", name="Tóc của tôi").click()
    card("hair_style:wavy").click()
    page.wait_for_function("__game.registry.get('character').hair_style === 'wavy'")
    page.get_by_role("button", name="Màu tóc: Bạc").first.click()
    page.wait_for_function("__game.registry.get('character').hair_color === '#c4cad8'")
    page.wait_for_timeout(300)
    page.screenshot(path=SHOTS / f"wardrobe-salon-{tag}.png")
    assert char()["outfit"] == "jumpsuit" and page.errors == []
