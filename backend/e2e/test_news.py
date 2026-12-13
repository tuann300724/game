"""Admin đăng thông báo, tặng quà, chỉnh cấp trên trang quản trị; người chơi thấy ngay và nhận quà."""
from __future__ import annotations

import sqlite3

import pytest

from .test_decor import SHOTS
from .test_exp_tracks import OVERLAP
from .test_wardrobe import move

W = "__game.scene.getScene('World')"
SIZES = pytest.mark.parametrize("size", [(375, 812), (1280, 720)], ids=lambda s: f"{s[0]}x{s[1]}")


@SIZES
def test_admin_news_and_gifts(open_house, server, folder, size) -> None:
    SHOTS.mkdir(exist_ok=True)
    tag = f"{size[0]}x{size[1]}"
    page = open_house(*size, touch=size[0] < 700)
    boss = open_house(*size, touch=size[0] < 700)
    name, boss_name = (p.evaluate("__game.registry.get('character').name") for p in (page, boss))
    con = sqlite3.connect(folder / "e2e.db", timeout=30)
    with con:
        con.execute("DELETE FROM announcements")
        con.execute("UPDATE users SET is_admin = 1 WHERE username = ?", (boss_name,))
    con.close()
    # Đứng trước bảng thông báo ở Sảnh
    move(page, folder, "hub", 29.5 * 32, 26.0 * 32)
    page.wait_for_function(f"{W}.findAction()?.kind === 'news'")

    page.evaluate("""() => { window.toasted = [];
        new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach((n) => toasted.push(n.textContent))))
          .observe(document.getElementById('toasts'), { childList: true }); }""")
    boss.on("dialog", lambda d: d.accept())
    boss.goto(f"{server}/admin")
    boss.get_by_role("tab", name="Thông báo").click()
    boss.get_by_label("Loại thông báo").select_option("event")
    boss.get_by_label("Tiêu đề").fill("Lễ hội câu cá cuối tuần")
    boss.get_by_label("Nội dung").fill("Bắt đầu 19 giờ tối thứ Bảy.\nCâu cá hiếm được tặng xu <b>x2</b>.")
    boss.get_by_role("button", name="Đăng thông báo").click()
    boss.locator(".admin-post").wait_for()
    boss.screenshot(path=SHOTS / f"admin-news-{tag}.png")

    # Người đang online thấy ngay trong chat, số trên nút và dấu ! trên bảng
    page.wait_for_function("document.querySelectorAll('.chat-news').length === 1")
    assert page.evaluate("window.toasted.some((t) => t.includes('Lễ hội câu cá'))")
    assert page.locator(".hud-badge").first.text_content() == "1"
    page.wait_for_timeout(500)
    page.screenshot(path=SHOTS / f"news-board-{tag}.png")
    bars = [".hud-card", ".hud-mini", ".hud-pills", ".hud-actions", ".minimap-box", ".action-btn", ".action-label", ".chat-wrap"]
    assert page.evaluate(OVERLAP, bars) == []
    page.evaluate(f"{W}.chat.setRoom('Phòng khác', [])")
    assert page.locator(".chat-news").count() == 1  # đổi khu vẫn còn tin

    # Tặng riêng một người và chỉnh cấp Câu cá
    boss.get_by_role("tab", name="Người chơi").click()
    boss.get_by_label("Tìm kiếm").fill(name)
    row = boss.locator("tr", has_text=name)
    row.get_by_role("button", name="Quản lý").click()
    boss.get_by_label("Số xu tặng").fill("250")
    boss.get_by_label("Lọc món quà").fill("hạt cà rốt")
    boss.get_by_label("Số lượng").fill("5")
    boss.get_by_role("button", name="+ Thêm món").click()
    boss.get_by_label("Lời nhắn").fill("Cảm ơn bạn đã báo lỗi")
    boss.screenshot(path=SHOTS / f"admin-gift-{tag}.png")
    boss.get_by_role("button", name="Gửi quà").click()
    page.wait_for_function("document.querySelector('.hud-badge').textContent === '2'")
    boss.locator("small", has_text="Chưa nhận").wait_for()
    boss.get_by_label("Loại kinh nghiệm").select_option("fishing")
    boss.get_by_label("Cấp mới").fill("6")
    boss.get_by_role("button", name="Đặt cấp").click()
    page.wait_for_function(f"{W}.character.skills.fishing.level === 6")
    boss.locator("dd", has_text="Cấp 6").wait_for()
    boss.screenshot(path=SHOTS / f"admin-user-{tag}.png")

    # Mở bảng bằng nút hành động rồi nhận quà
    coins = page.evaluate(f"{W}.character.coins")
    page.wait_for_timeout(3500)
    page.evaluate(f"{W}.doAction()")
    page.locator(".news-gift").wait_for()
    page.wait_for_timeout(300)
    page.screenshot(path=SHOTS / f"news-panel-{tag}.png")
    assert "<b>x2</b>" in page.locator(".news-post p").inner_text()  # chữ thường, không chạy HTML
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.get_by_role("button", name="Nhận quà").click()
    page.wait_for_function(f"{W}.character.coins === {coins + 250}")
    page.wait_for_function("!document.querySelector('.news-gift')")
    page.keyboard.press("Escape")
    assert page.locator(".hud-badge").first.is_hidden()

    # Gỡ thông báo thì biến mất ở cả hai nơi
    boss.get_by_role("button", name="Đóng").click()
    boss.get_by_role("tab", name="Thông báo").click()
    boss.get_by_role("button", name="Gỡ").click()
    page.wait_for_function("!document.querySelector('.chat-news')")
    boss.get_by_role("tab", name="Tặng quà").click()
    form = boss.locator(".admin-main")
    form.get_by_label("Số xu tặng").fill("10")
    form.get_by_label("Lời nhắn").fill("Quà cho mọi người")
    boss.screenshot(path=SHOTS / f"admin-gift-all-{tag}.png")
    form.get_by_role("button", name="Gửi quà").click()
    page.wait_for_function("document.querySelector('.hud-badge').textContent === '1'")
    assert page.errors == [] and boss.errors == []
