"""Máy chủ và trình duyệt cho kiểm thử giao diện (Playwright).

Chạy trên database tạm, không đụng tới game.db. Dùng Chrome hoặc Edge có sẵn trong máy nên không cần tải trình duyệt.
"""
from __future__ import annotations

import os
import secrets
import socket
import sqlite3
import subprocess
import sys
import time
import urllib.request
from contextlib import contextmanager
from pathlib import Path

import pytest

pytest.importorskip("playwright", reason="Chưa cài Playwright: pip install -r requirements-e2e.txt")
from playwright.sync_api import Error, sync_playwright  # noqa: E402

BACKEND = Path(__file__).resolve().parents[1]


def furnish(db: Path, name: str, template_id: str) -> None:
    """Đổi nhà của người chơi sang mẫu khác, đồ tặng sẵn dời theo đúng luật nâng cấp."""
    sys.path.insert(0, str(BACKEND))
    from app.services.game_data import get_game_data
    from app.services.house_rules import Spec, fit_to_template, room_of

    data = get_game_data()
    housing, rows = data.housing, data.housing.rules.wall_rows
    items = [Spec(i, **f.model_dump()) for i, f in enumerate(housing.starting_furniture)]
    target = housing.template(template_id)
    kept, _ = fit_to_template(items, housing.template(housing.rules.starting_template), target, data.furniture.by_id(), rows)
    con = sqlite3.connect(db, timeout=30)
    with con:
        (house,) = con.execute("SELECT h.id FROM houses h JOIN characters c ON c.id = h.owner_id WHERE c.name = ?", (name,)).fetchone()
        con.execute("UPDATE houses SET template_id = ? WHERE id = ?", (template_id, house))
        con.execute("DELETE FROM placed_furniture WHERE house_id = ?", (house,))
        con.executemany("INSERT INTO placed_furniture (house_id, furniture_id, floor, room_id, layer, x, y, rotation, created_at)"
                        " VALUES (?, ?, ?, ?, ?, ?, ?, ?, '2026-01-01 00:00:00')",
                        [(house, s.furniture_id, s.floor, room_of(s, target, rows).id, s.layer, s.x, s.y, s.rotation) for s in kept])
    con.close()


@pytest.fixture(scope="session")
def folder(tmp_path_factory):
    return tmp_path_factory.mktemp("e2e")


@contextmanager
def serve(folder: Path, db: str = "e2e.db", **extra: str):
    """Chạy máy chủ game trên database tạm, trả về địa chỉ. extra: biến môi trường thêm (vd. DATA_DIR)."""
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    env = {**os.environ, "DATABASE_URL": f"sqlite:///{(folder / db).as_posix()}", "PYTHONUTF8": "1",
           "EMAIL_VERIFICATION": "false", "SMTP_HOST": "", **extra}
    with open(folder / "server.log", "w", encoding="utf-8") as log:
        proc = subprocess.Popen([sys.executable, "-m", "uvicorn", "app.main:app", "--port", str(port)],
                                cwd=BACKEND, env=env, stdout=log, stderr=log)
        url = f"http://127.0.0.1:{port}"
        try:
            for _ in range(120):
                try:
                    urllib.request.urlopen(url, timeout=1).close()
                    break
                except OSError:
                    if proc.poll() is not None:
                        break
                    time.sleep(0.5)
            else:
                proc.kill()
            if proc.poll() is not None:
                pytest.fail((folder / "server.log").read_text(encoding="utf-8")[-3000:])
            yield url
        finally:
            proc.kill()
            proc.wait()


@pytest.fixture(scope="session")
def server(folder):
    with serve(folder) as url:
        yield url


@pytest.fixture(scope="session")
def browser():
    with sync_playwright() as p:
        for channel in ("chrome", "msedge", None):
            try:
                # Mặc định vẽ bằng CPU (máy CI không có GPU); E2E_GPU=1 dùng card màn hình cho nhanh
                args = [] if os.environ.get("E2E_GPU") else ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
                b = p.chromium.launch(channel=channel, args=args)
                break
            except Error:
                continue
        else:
            pytest.skip("Không có Chrome/Edge; chạy: playwright install chromium")
        yield b
        b.close()


@pytest.fixture
def open_house(server, browser, folder):
    """Trả về hàm mở nhà của một người chơi mới tinh (đủ nội thất tặng sẵn) ở cỡ màn hình cho trước."""
    contexts = []

    def _open(width: int, height: int, touch: bool = True, template: str | None = None):
        ctx = browser.new_context(viewport={"width": width, "height": height}, has_touch=touch, is_mobile=touch)
        contexts.append(ctx)
        page = ctx.new_page()
        page.errors = []
        page.on("pageerror", lambda e: page.errors.append(str(e)))
        page.goto(server)
        tag = secrets.token_hex(4)
        page.evaluate("""async ([name, pw]) => {
            const c = await import('/src/api/client.js');
            const r = await c.request('POST', '/auth/register', { username: name, password: pw });
            c.setToken(r.access_token ?? r.token);
            const ch = await c.request('POST', '/characters', { name, hair_color: '#5b4636', shirt_color: '#ffb3c7' });
            localStorage.setItem(`dkb_tutorial_${(ch.character ?? ch).id}`, '1');
        }""", [f"e2e{tag}", secrets.token_urlsafe(12) + "aA1"])
        page.reload()
        page.wait_for_function("window.__game?.scene.isActive('World') && __game.scene.getScene('World').player", timeout=60000)
        if template:
            furnish(folder / "e2e.db", f"e2e{tag}", template)
        page.evaluate("""async () => {
            const { api } = await import('/src/api/client.js');
            const { house } = await api.myHouse();
            __game.scene.getScene('World').scene.start('House', { houseId: house.id, own: true });
        }""")
        page.wait_for_function("__game.scene.isActive('House') && __game.scene.getScene('House').ready", timeout=30000)
        return page

    yield _open
    for c in contexts:
        c.close()
