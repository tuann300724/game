"""Ảnh đại diện: chọn file, cắt, lưu; mình và người khác đều thấy; gỡ ảnh."""
from __future__ import annotations

from pathlib import Path

import pytest

from .conftest import serve
from .test_sea import SIZES, Page, W

LOGO = Path(__file__).resolve().parents[2] / "frontend" / "assets" / "logo.png"


@pytest.fixture(scope="module")
def avatar_server(folder):
    with serve(folder, "avatar.db") as url:
        yield url


def choose(p: Page, label: str, path: Path) -> None:
    with p.page.expect_file_chooser() as chooser:
        p.page.get_by_role("button", name=label).first.click()
    chooser.value.set_files(str(path))


@SIZES
def test_avatar(avatar_server, browser, folder, tmp_path, size) -> None:
    p, other = (Page(browser, avatar_server, folder / "avatar.db", size) for _ in range(2))
    page = p.page
    page.reload()
    page.wait_for_function(f"window.__game?.scene.isActive('World') && {W}.player?.active")
    page.evaluate(f"{W}.showProfile()")
    page.locator(".pf-photo canvas").wait_for()
    # File không phải ảnh: báo lỗi, trang vẫn còn
    fake = tmp_path / "gia.png"
    fake.write_text("không phải ảnh", encoding="utf-8")
    choose(p, "Đổi ảnh đại diện", fake)
    page.get_by_text("Không mở được ảnh này").wait_for()
    choose(p, "Đổi ảnh đại diện", LOGO)
    crop = page.locator(".avatar-crop")
    crop.wait_for()
    before = crop.evaluate("(c) => c.toDataURL()")
    page.get_by_label("Phóng to").evaluate("(el) => { el.value = 1.6; el.dispatchEvent(new Event('input')); }")
    box = crop.bounding_box()
    page.mouse.move(box["x"] + 100, box["y"] + 100)
    page.mouse.down()
    page.mouse.move(box["x"] + 130, box["y"] + 140, steps=4)
    page.mouse.up()
    assert crop.evaluate("(c) => c.toDataURL()") != before
    assert page.evaluate("(() => { const b = document.querySelector('.modal-body'); return b.scrollWidth <= b.clientWidth + 1; })()")
    p.shot("avatar-crop")
    page.get_by_role("button", name="Dùng ảnh này").click()
    photo = page.locator(".pf-photo img.photo")
    photo.wait_for()
    page.wait_for_function("(() => { const i = document.querySelector('.pf-photo img.photo'); return i.complete && i.naturalWidth === 256; })()")
    token = page.evaluate(f"{W}.character.avatar")
    assert token and page.evaluate("[...document.querySelectorAll('.hud-avatar-btn img.photo, .hud-mini img.photo')].every((i) => !i.hidden && i.src.includes('%s'))" % token)
    p.shot("avatar-profile")
    # Người khác mở trang thấy ảnh, và không có nút đổi
    other.page.reload()
    other.page.wait_for_function(f"window.__game?.scene.isActive('World') && {W}.player?.active")
    other.page.evaluate(f"{W}.showProfile({p.id})")
    other.page.locator(".pf-photo img.photo").wait_for()
    assert other.page.locator("button.pf-photo").count() == 0
    page.get_by_role("button", name="Gỡ ảnh").click()
    page.locator(".pf-photo canvas").wait_for()
    page.keyboard.press("Escape")
    p.shot("avatar-hud-removed")
    assert page.evaluate(f"{W}.character.avatar") is None
    assert p.errors == other.errors == []
    p.ctx.close()
    other.ctx.close()
