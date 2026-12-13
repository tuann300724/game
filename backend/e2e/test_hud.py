"""HUD ngoài đảo trên điện thoại: gọn, không che màn hình, chạm mới mở phần chi tiết."""
from __future__ import annotations

import pytest

from .test_decor import SHOTS


@pytest.mark.parametrize("size", [(360, 640), (390, 844), (844, 390)], ids=lambda s: f"{s[0]}x{s[1]}")
def test_mobile_hud(open_house, size) -> None:
    SHOTS.mkdir(exist_ok=True)
    page = open_house(*size)
    page.reload()
    page.wait_for_function("window.__game?.scene.isActive('World') && __game.scene.getScene('World').player", timeout=60000)
    page.locator(".hud-mini[aria-label]").wait_for()
    page.wait_for_timeout(3500)
    page.screenshot(path=SHOTS / f"hud-{size[0]}x{size[1]}.png")
    covered = page.evaluate("""['.hud-mini', '.env-pill', '.hud-card', '.hud-more', '.hud-actions > .btn-round', '.hud-menu', '.minimap-box']
        .reduce((sum, q) => { const b = document.querySelector(q).getBoundingClientRect(); return sum + b.width * b.height; }, 0) / innerWidth / innerHeight""")
    assert covered < 0.14
    card, menu = page.locator(".hud-card"), page.locator(".hud-more")
    page.locator(".hud-menu").tap()
    assert menu.is_visible() and not card.is_visible()
    page.wait_for_timeout(200)
    page.screenshot(path=SHOTS / f"hud-{size[0]}x{size[1]}-menu.png")
    page.locator(".hud-mini").tap()
    assert card.is_visible() and not menu.is_visible()
    box = card.bounding_box()
    assert box["y"] + box["height"] <= size[1]
    page.touchscreen.tap(size[0] * 0.6, size[1] * 0.7)
    assert not card.is_visible()
    page.locator(".hud-menu").tap()
    page.locator('.hud-online[title="Đang online"]').tap()
    page.locator(".panel[role=dialog], .modal-backdrop .panel").first.wait_for()
    assert not menu.is_visible() and page.errors == []
