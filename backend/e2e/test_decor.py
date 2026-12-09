"""Chế độ trang trí nhà trên nhiều cỡ màn hình: bố cục không chồng/tràn, nút đủ to, thao tác bằng cảm ứng và chuột.

Ảnh chụp được lưu ở backend/e2e/screenshots/.
"""
from __future__ import annotations

from pathlib import Path

import pytest

SHOTS = Path(__file__).parent / "screenshots"
SIZES = [(360, 640), (390, 844), (412, 915), (768, 1024), (844, 390)]
S = "__game.scene.getScene('House')"

# Các khối giao diện đang hiện + vùng phòng; trả về danh sách lỗi bố cục
LAYOUT_JS = """() => {
  const s = __game.scene.getScene('House');
  const errs = [];
  const W = innerWidth, H = innerHeight;
  const seen = (e) => e.checkVisibility({ visibilityProperty: true });
  const name = (e) => e.getAttribute('aria-label') || e.textContent || e.className;
  const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
  const cross = (a, b) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 1;
  const ui = document.querySelector('.house-ui');
  const scroller = (e) => e.closest('.sheet-body, .sheet-tabs');

  const controls = [...ui.querySelectorAll('button, input, .house-info')].filter(seen);
  for (const e of controls) {
    const b = box(e);
    if (b.w < 43.9 || b.h < 43.9) errs.push(`nhỏ hơn 44px: ${name(e)} ${b.w}x${b.h}`);
    if (!scroller(e) && (b.l < -0.5 || b.t < -0.5 || b.r > W + 0.5 || b.b > H + 0.5)) errs.push(`tràn màn hình: ${name(e)}`);
    for (const t of e.querySelectorAll('small')) {
      if (seen(t) && !scroller(e) && t.getBoundingClientRect().width > b.w) errs.push(`chữ bị tràn nút: ${name(e)}`);
    }
  }
  const fixed = controls.filter((e) => !scroller(e));
  const sheet = ui.querySelector('.decor-sheet');
  fixed.forEach((a, i) => fixed.slice(i + 1).forEach((b) => {
    if (cross(box(a), box(b))) errs.push(`chồng nhau: ${name(a)} / ${name(b)}`);
  }));
  for (const bar of ui.querySelectorAll('.decor-bar')) if (bar.scrollWidth > bar.clientWidth + 1) errs.push('thanh công cụ phải cuộn ngang');
  if (document.documentElement.scrollWidth > W) errs.push('trang cuộn ngang');

  // Phòng (không tính khung gỗ 12px bao ngoài) không bị nút nào đè lên
  const v = s.view;
  const room = { l: v.x, t: v.y, r: v.x + s.roomW * v.zoom, b: v.y + s.roomH * v.zoom };
  if (room.l < 0 || room.t < 0 || room.r > W || room.b > H) errs.push(`phòng tràn màn hình ${JSON.stringify(room)}`);
  for (const e of fixed) if (!e.closest('.decor-sheet') && cross(room, box(e))) errs.push(`đè lên phòng: ${name(e)}`);
  if (sheet) {
    const b = box(sheet);
    const hidden = Math.max(0, Math.min(room.r, b.r) - Math.max(room.l, b.l)) * Math.max(0, Math.min(room.b, b.b) - Math.max(room.t, b.t));
    if (W < H && b.h > H * 0.45 + 1) errs.push(`ngăn kéo cao ${b.h}px > 45%`);
    if (hidden > 0.45 * H * (room.r - room.l)) errs.push('ngăn kéo che phòng quá 45% chiều cao màn hình');
    if (hidden > 0.75 * (room.r - room.l) * (room.b - room.t)) errs.push('ngăn kéo che gần hết phòng');
  }
  if (s.decorMode && ui.querySelector('.joy-zone')) errs.push('joystick vẫn còn khi trang trí');
  return errs;
}"""


class Decor:
    """Điều khiển phòng bằng thao tác thật (chạm/chuột) qua tọa độ màn hình."""

    def __init__(self, page, touch: bool):
        self.page, self.touch = page, touch
        self.cdp = page.context.new_cdp_session(page) if touch else None

    def js(self, expr: str, arg=None):
        return self.page.evaluate(f"(a) => {{ const s = {S}; return {expr}; }}", arg)

    def button(self, label: str) -> None:
        loc = self.page.locator(f".house-ui button:visible[aria-label^='{label}']").first
        loc.tap() if self.touch else loc.click()
        self.page.wait_for_timeout(80)

    def key_of(self, fid: str):
        return self.js("Object.values(s.work.placed).find((p) => p.furniture_id === a && p.floor === s.floor)?.key", fid)

    def spec(self, key):
        return self.js("s.work.placed[a] && { ...s.work.placed[a] }", key)

    def point(self, key) -> tuple[float, float]:
        """Một điểm trên màn hình trúng hình vẽ của món đồ và không bị món khác che."""
        p = self.js("""(() => {
            const b = s.sprites.get(String(a)).getBounds();
            for (let y = b.bottom - 3; y > b.y; y -= 3) for (let x = b.x + 3; x < b.right; x += 3) {
              const p = { x: Math.round(x * s.view.zoom + s.view.x), y: Math.round(y * s.view.zoom + s.view.y) };
              if (s.hitTest(p) === a) return [p.x, p.y];
            }
            return null;
        })()""", key)
        assert p, f"không bấm trúng được món {key}"
        return tuple(p)

    def tap(self, x: float, y: float) -> None:
        (self.page.touchscreen.tap if self.touch else self.page.mouse.click)(x, y)
        self.page.wait_for_timeout(60)

    def press(self, x, y):
        if self.touch:
            self.cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
        else:
            self.page.mouse.move(x, y)
            self.page.mouse.down()

    def move(self, x, y):
        if self.touch:
            self.cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x, "y": y}]})
        else:
            self.page.mouse.move(x, y)

    def release(self):
        if self.touch:
            self.cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        else:
            self.page.mouse.up()
        self.page.wait_for_timeout(80)

    def drag(self, key, dx_cells: float, dy_cells: float, shot: str | None = None) -> None:
        x, y = self.point(key)
        cell = 32 * self.js("s.view.zoom")
        self.press(x, y)
        for i in range(1, 7):
            self.move(x + dx_cells * cell * i / 6, y + dy_cells * cell * i / 6)
        if shot:
            self.page.wait_for_timeout(150)
            self.page.screenshot(path=SHOTS / shot)
        self.release()


@pytest.fixture
def decor(open_house):
    SHOTS.mkdir(exist_ok=True)

    def _start(w: int, h: int, touch: bool = True) -> Decor:
        d = Decor(open_house(w, h, touch), touch)
        if touch:
            errs = d.page.evaluate(LAYOUT_JS)
            d.page.screenshot(path=SHOTS / f"{w}x{h}-0-di-lai.png")
            assert not errs, f"lúc đi lại trong nhà: {errs}"
        d.button("Trang trí")
        d.page.wait_for_timeout(3200)  # chờ thông báo hướng dẫn biến mất
        return d

    return _start


@pytest.mark.parametrize("size", SIZES, ids=lambda s: f"{s[0]}x{s[1]}")
def test_layout(decor, size) -> None:
    d = decor(*size)
    tag = f"{size[0]}x{size[1]}"
    check = lambda when: (d.page.wait_for_timeout(120), d.page.screenshot(path=SHOTS / f"{tag}-{when}.png"),
                          pytest.fail(f"{when}: {errs}") if (errs := d.page.evaluate(LAYOUT_JS)) else None)
    check("1-trang-tri")
    d.tap(*d.point(d.key_of("ban_tron_go")))
    check("2-chon-do")
    d.button("Cất vào kho")
    for i, label in enumerate(("Kho đồ", "Sàn & tường", "Bố cục")):
        d.button(label)
        check(f"{3 + i}-{('kho-do', 'san-tuong', 'bo-cuc')[i]}")
        if d.page.locator(".sheet-close").is_visible():
            d.button("Đóng")
    assert d.page.errors == []


@pytest.mark.parametrize("size", SIZES, ids=lambda s: f"{s[0]}x{s[1]}")
def test_every_item_selectable(decor, size) -> None:
    """Lỗi gốc: lớp DOM trong suốt phủ lên canvas làm chạm vào đồ không ăn."""
    d = decor(*size)
    for _ in range(2):
        keys = d.js("[...s.sprites.values()].map((o) => o.getData('key'))")
        assert len(keys) > 5
        for key in keys:
            d.tap(*d.point(key))
            assert d.js("s.selected") == key
        d.button("Đổi tầng")


@pytest.mark.parametrize(("size", "touch"), [*((s, True) for s in SIZES), ((1280, 800), False)],
                         ids=[*(f"{w}x{h}" for w, h in SIZES), "chuot-1280x800"])
def test_edit_and_save(decor, size, touch) -> None:
    d = decor(*size, touch)
    table, vase, clock = d.key_of("ban_tron_go"), d.key_of("binh_hoa"), d.key_of("dong_ho_tuong")
    before = {k: d.spec(k) for k in (table, vase, clock)}

    # Kéo bàn: lọ hoa trên bàn đi theo
    d.drag(table, 0, 1, f"{size[0]}x{size[1]}-6-dang-keo.png")
    assert d.spec(table)["y"] == before[table]["y"] + 1
    assert d.spec(vase)["y"] == before[vase]["y"] + 1
    d.button("Hoàn tác")
    assert d.spec(table) == before[table] and d.spec(vase) == before[vase]
    d.button("Làm lại")
    assert d.spec(table)["y"] == before[table]["y"] + 1

    # Thả vào chỗ sai (đè lên chậu cây): trả về chỗ cũ
    chair = d.key_of("ghe_go")
    old = d.spec(chair)
    cactus = d.spec(d.key_of("cay_xuong_rong"))
    d.drag(chair, cactus["x"] - old["x"], cactus["y"] - old["y"])
    assert d.spec(chair) == old and d.js("s.holding") is None

    # Đồ treo tường kéo xuống sàn vẫn bám tường
    d.drag(clock, 1, 4)
    assert d.spec(clock)["layer"] == "wall" and d.spec(clock)["x"] == before[clock]["x"] + 1

    # Nhấn giữ 0,4 giây để nhấc ngay, thả ra thì về chỗ cũ
    d.press(*d.point(chair))
    d.page.wait_for_timeout(550)
    assert d.js("s.holding?.key") == chair
    d.release()
    assert d.spec(chair) == old

    # Nút Di chuyển rồi chạm vào ô trống
    d.tap(*d.point(chair))
    d.button("Di chuyển")
    z, vx, vy = d.js("[s.view.zoom, s.view.x, s.view.y]")
    d.tap(vx + (8 * 32 + 16) * z, vy + (12 * 32 + 16) * z)
    assert (d.spec(chair)["x"], d.spec(chair)["y"]) == (8, 12)

    # Xoay (nút trên điện thoại, phím R trên máy tính)
    d.button("Xoay") if touch else d.page.keyboard.press("r")
    d.page.wait_for_timeout(80)
    assert d.spec(chair)["rotation"] == 1

    # Chạm chỗ trống để bỏ chọn
    d.tap(vx + (1 * 32 + 16) * z, vy + (13 * 32 + 16) * z)
    assert d.js("s.selected") is None

    # Cất một ghế, lấy lại từ kho; nhân đôi khi kho còn; bán một món
    d.tap(*d.point(chair))
    d.button("Cất vào kho")
    assert d.spec(chair) is None and d.js("s.work.storage.ghe_go") == 1
    other = d.key_of("ghe_go")
    d.tap(*d.point(other))
    d.button("Nhân đôi")
    assert d.js("s.work.storage.ghe_go") == 0
    d.button("Cất vào kho")
    d.button("Kho đồ")
    card = d.page.locator(".decor-sheet [data-id=ghe_go]")
    card.tap() if touch else card.click()
    if not touch:
        d.tap(vx + (1 * 32 + 16) * z, vy + (13 * 32 + 16) * z)
    assert d.js("s.work.storage.ghe_go") == 0 and d.js("s.holding") is None
    if d.js("Boolean(s.sheet)"):
        d.button("Kho đồ")
    d.tap(*d.point(d.key_of("cay_xuong_rong")))
    d.button("Bán")
    coins = d.js("s.registry.get('character').coins")

    # Hủy khi chưa lưu phải hỏi lại
    d.button("Hủy")
    d.page.get_by_text("Ở lại").click()
    assert d.js("s.decorMode && s.dirty")

    # Lưu: đúng một request, server nhận đủ thay đổi
    d.page.wait_for_timeout(300)
    saves = []
    d.page.on("request", lambda r: saves.append(r) if r.url.endswith("/houses/me/interior") else None)
    draft = d.js("Object.values(s.work.placed).map((p) => [p.furniture_id, p.floor, p.layer, p.x, p.y, p.rotation].join()).sort()")
    d.button("Lưu")
    d.page.wait_for_function(f"!{S}.decorMode", timeout=10000)
    assert d.page.locator(".house-info [data-state=saved]").count() == 1
    assert len(saves) == 1
    server = d.page.evaluate("""async () => {
        const { api } = await import('/src/api/client.js');
        return (await api.myHouse()).house.placed.map((p) => [p.furniture_id, p.floor, p.layer, p.x, p.y, p.rotation].join()).sort();
    }""")
    assert server == draft
    assert d.js("s.registry.get('character').coins") > coins
    assert d.page.errors == []


def test_pan_and_pinch(decor) -> None:
    d = decor(390, 844)
    fit = d.js("s.view.zoom")
    touch = lambda kind, *pts: d.cdp.send("Input.dispatchTouchEvent", {
        "type": kind, "touchPoints": [{"x": x, "y": y, "id": i} for i, (x, y) in enumerate(pts)]})
    touch("touchStart", (170, 480))
    touch("touchStart", (170, 480), (220, 480))
    for k in range(1, 6):
        touch("touchMove", (170 - 10 * k, 480), (220 + 10 * k, 480))
    touch("touchEnd")
    d.page.wait_for_timeout(150)
    assert d.js("s.view.zoom") > fit * 1.8
    assert d.js("s.dirty") is False
    d.page.screenshot(path=SHOTS / "390x844-7-phong-to.png")

    # Kéo một ngón vào chỗ trống: dời khung nhìn, không dời đồ
    x0, p = d.js("s.view.x"), d.js("""(() => {
        for (let y = 250; y < 650; y += 10) for (let x = 100; x < 300; x += 10) if (s.hitTest({ x, y }) == null) return [x, y];
    })()""")
    d.press(*p)
    for k in range(1, 6):
        d.move(p[0] + 8 * k, p[1])
    d.release()
    assert d.js("s.view.x") > x0 and d.js("s.dirty") is False
    d.button("Vừa khung")
    assert d.js("s.view.zoom") == fit


def test_sheet_drag(decor) -> None:
    """Kéo ngăn kéo xuống để thu nhỏ, kéo hẳn xuống để đóng."""
    d = decor(390, 844)
    d.button("Sàn & tường")
    height = lambda: d.page.evaluate("document.querySelector('.decor-sheet')?.offsetHeight ?? 0")
    full = height()
    for target in (100, 400):
        b = d.page.locator(".sheet-grip").bounding_box()
        x, y = b["x"] + b["width"] / 2, b["y"] + 8
        d.press(x, y)
        d.move(x, y + target / 2)
        d.move(x, y + target)
        d.release()
        if target == 100:
            assert 0 < height() < full
    assert height() == 0
