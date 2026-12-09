"""Cửa hàng: Chọn tất cả rồi bán thì mọi loại đều được bán."""
from __future__ import annotations

import sqlite3

from app.services.game_data import get_game_data

from .test_wardrobe import move


def test_sell_everything(open_house, folder) -> None:
    page = open_house(390, 844)
    me = page.evaluate("__game.registry.get('character').id")
    con = sqlite3.connect(folder / "e2e.db", timeout=30)
    with con:
        con.executemany("INSERT INTO inventory_items (character_id, item_code, quantity, updated_at) VALUES (?, ?, ?, '2026-01-01 00:00:00')",
                        [(me, "crop_carrot", 120), (me, "crop_sunflower", 4), (me, "crop_tulip", 2)])
    con.close()
    door = get_game_data().world.building_door("Tạp Hóa Làng")
    move(page, folder, "hub", door[0], door[1] + 14)
    page.evaluate("(() => { const w = __game.scene.getScene('World'); return w.openShop(w.gameData.shops.shops.find((s) => s.id === 'general')); })()")
    assert page.locator(".sell-row").count() == 3
    page.get_by_label("Chọn tất cả").check()
    page.get_by_role("button", name="Bán đã chọn").click()
    page.get_by_text("Đã bán 126 món (3 loại)").wait_for()
    page.get_by_text("Bạn chưa có nông sản nào để bán.").wait_for()
    assert page.errors == []
