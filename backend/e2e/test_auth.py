"""Đăng ký và đăng nhập bằng mã gửi qua email. Không có SMTP nên mã được in vào log của server."""
from __future__ import annotations

import re
import secrets
import sqlite3
import time

import pytest

from app.services.security import hash_password

from .conftest import serve
from .test_sea import SHOTS, SIZES


@pytest.fixture  # mỗi bài một server: giới hạn đăng nhập tính theo IP
def mail_server(tmp_path_factory):
    folder = tmp_path_factory.mktemp("auth")
    with serve(folder, "auth.db", EMAIL_VERIFICATION="true") as url:
        yield url, folder


@pytest.fixture
def screen(browser):
    contexts = []

    def _open(size):
        ctx = browser.new_context(viewport={"width": size[0], "height": size[1]})
        contexts.append(ctx)
        page = ctx.new_page()
        page.errors = []
        page.on("pageerror", lambda e: page.errors.append(str(e)))
        return page

    yield _open
    for c in contexts:
        c.close()


def code_for(folder, name: str, nth: int = 1) -> str:
    """Mã thứ nth gửi cho tài khoản này."""
    for _ in range(50):
        found = re.findall(rf"Chào {name},\s+Mã xác minh .*?(\d{{6}})", (folder / "server.log").read_text(encoding="utf-8"))
        if len(found) >= nth:
            return found[nth - 1]
        time.sleep(0.1)
    raise AssertionError("Không thấy mã trong log")


def fill(page, name: str, email: str | None = None) -> None:
    page.get_by_label("Tên đăng nhập").fill(name)
    page.locator("#auth-password").fill("matkhau123")
    if email:
        page.locator("#auth-confirm").fill("matkhau123")
        page.locator("#auth-email").fill(email)


@SIZES
def test_register_then_login_on_new_device(mail_server, screen, size) -> None:
    url, folder = mail_server
    name = f"moi_{secrets.token_hex(3)}"
    page = screen(size)
    page.goto(url)
    page.get_by_role("tab", name="Đăng ký").click()
    page.locator("#auth-email").wait_for()
    fill(page, name, f"{name}@example.com")
    page.screenshot(path=str(SHOTS / f"auth-register-{size[0]}x{size[1]}.png"))
    page.get_by_role("button", name="Tạo tài khoản").click()
    page.locator("#verify-code").wait_for()
    right = code_for(folder, name)
    page.locator("#verify-code").fill(f"{(int(right) + 1) % 10**6:06d}")
    page.get_by_text("Còn 4 lần thử").wait_for()
    page.screenshot(path=str(SHOTS / f"auth-code-{size[0]}x{size[1]}.png"))
    assert page.get_by_role("button", name="Gửi lại mã").is_disabled()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.locator("#verify-code").fill(right)  # đủ 6 số thì tự gửi
    page.get_by_text("Tạo nhân vật").wait_for(timeout=15000)

    # Cùng trình duyệt: đăng nhập lại khỏi nhập mã
    page.evaluate("localStorage.removeItem('dkb_token')")
    page.reload()
    fill(page, name)
    page.get_by_role("button", name="Vào đảo").click()
    page.get_by_text("Tạo nhân vật").wait_for(timeout=15000)

    # Trình duyệt khác: phải nhập mã mới
    other = screen(size)
    other.goto(url)
    fill(other, name)
    other.get_by_role("button", name="Vào đảo").click()
    other.get_by_text("Thiết bị mới").wait_for()
    other.get_by_role("button", name="← Quay lại").click()
    assert other.get_by_label("Tên đăng nhập").input_value() == name
    other.get_by_role("button", name="Vào đảo").click()
    other.locator("#verify-code").wait_for()
    other.locator("#verify-code").fill(code_for(folder, name, 3))
    other.get_by_text("Tạo nhân vật").wait_for(timeout=15000)
    assert page.errors == other.errors == []


def test_old_admin_links_email(mail_server, screen) -> None:
    """Tài khoản quản trị tạo từ trước, chưa có email: thêm email ngay ở trang /admin."""
    url, folder = mail_server
    con = sqlite3.connect(folder / "auth.db", timeout=30)
    with con:
        con.execute("INSERT INTO users (username, password_hash, is_active, is_admin, token_version, created_at) VALUES ('sep_cu', ?, 1, 1, 0, '2026-01-01 00:00:00.000000')",
                    (hash_password("matkhau123"),))
    con.close()
    page = screen((1280, 720))
    page.goto(f"{url}/admin")
    page.get_by_label("Tên tài khoản").fill("sep_cu")
    page.get_by_label("Mật khẩu").fill("matkhau123")
    page.get_by_role("button", name="Đăng nhập").click()
    page.locator("#verify-email").fill("sai")
    page.get_by_role("button", name="Gửi mã").click()
    page.get_by_text("Email chưa đúng").wait_for()
    page.locator("#verify-email").fill("sep@example.com")
    page.get_by_role("button", name="Gửi mã").click()
    page.locator("#verify-code").wait_for()
    page.screenshot(path=str(SHOTS / "auth-admin.png"))
    page.locator("#verify-code").fill(code_for(folder, "sep_cu"))
    page.get_by_text("Nhật ký").first.wait_for(timeout=15000)
    assert page.errors == []
