"""Nhà chia phòng: đủ 4 mẫu nhà trên điện thoại, cầu thang, chọn phòng, thiết bị cố định, xem trước nâng cấp."""
from __future__ import annotations

import pytest

from .test_decor import SHOTS, Decor

S = "__game.scene.getScene('House')"
FLOORS = {"go_nho": 2, "cap_bon": 1, "hai_tang": 2, "biet_thu": 3}


@pytest.fixture
def house(open_house):
    SHOTS.mkdir(exist_ok=True)
    return lambda template, w=390, h=844, touch=True: Decor(open_house(w, h, touch, template), touch)


@pytest.mark.parametrize("template", FLOORS)
def test_every_house_on_mobile(house, template) -> None:
    """Chụp từng tầng (lúc đi lại và toàn cảnh); đi thử tới mọi phòng bằng luật va chạm thật."""
    d = house(template)
    d.page.wait_for_timeout(3500)  # chờ các dòng chào tan hết cho ảnh rõ
    for floor in range(FLOORS[template]):
        d.page.wait_for_timeout(500 if floor == 0 else 3000)
        assert d.js("s.floor") == floor
        d.page.screenshot(path=SHOTS / f"nha-{template}-tang{floor + 1}.png")
        # Loang từ chỗ đứng theo bước 8px: phải tới được mọi phòng
        rooms = d.js("""(() => {
            const blocked = s.blockedCells(), seen = new Set(), found = new Set(), todo = [[s.pos.x, s.pos.y]];
            while (todo.length) {
              const [x, y] = todo.pop();
              if (seen.has(x + ',' + y) || !s.canStand(x, y, blocked)) continue;
              seen.add(x + ',' + y);
              const r = s.plan.floor.get(Math.floor(x / 32) + ',' + Math.floor(y / 32));
              if (r) found.add(r.id);
              todo.push([x + 8, y], [x - 8, y], [x, y + 8], [x, y - 8]);
            }
            return [found.size, s.plan.rooms.length];
        })()""")
        assert rooms[0] == rooms[1]
        d.button("Trang trí")
        d.page.wait_for_timeout(3000)
        d.page.screenshot(path=SHOTS / f"nha-{template}-tang{floor + 1}-toan-canh.png")
        d.button("Xem nhà")
        if floor + 1 < FLOORS[template]:
            d.button("Đổi tầng")
            d.page.wait_for_function(f"{S}.floor === {floor + 1} && !{S}.changing")
    assert d.page.errors == []


def test_stairs(house) -> None:
    d = house("hai_tang", 1280, 800, touch=False)
    # Đi bộ vào cầu thang: lên tầng 2, giữ phím không bị chạy ngược xuống
    d.page.evaluate(f"() => {{ const s = {S}; s.pos = {{ x: 6.5 * 32, y: 11.5 * 32 }}; }}")
    d.page.keyboard.down("w")
    d.page.wait_for_function(f"{S}.floor === 1 && !{S}.changing", timeout=15000)
    d.page.wait_for_timeout(900)
    assert d.js("s.floor") == 1
    d.page.keyboard.up("w")
    # Chạm vào cầu thang: xuống lại tầng 1
    d.page.wait_for_timeout(300)
    x, y = d.js("(() => { const b = s.fixtures.get('thang_xuong').getBounds(); return [b.centerX * s.view.zoom + s.view.x, b.centerY * s.view.zoom + s.view.y]; })()")
    d.tap(x, y)
    d.page.wait_for_function(f"{S}.floor === 0 && !{S}.changing", timeout=8000)
    assert d.js("[s.pos.x, s.pos.y]") == [6.5 * 32, 10.5 * 32]
    assert d.page.errors == []


def test_fixture_locked_and_skin(house) -> None:
    d = house("hai_tang")
    d.button("Trang trí")
    d.page.wait_for_timeout(3000)
    x, y = d.js("(() => { const b = s.fixtures.get('bep_nau').getBounds(); return [b.centerX * s.view.zoom + s.view.x, b.centerY * s.view.zoom + s.view.y]; })()")
    d.tap(x, y)
    assert d.js("s.fixed") == "bep_nau" and d.js("s.selected") is None
    d.page.screenshot(path=SHOTS / "390x844-8-thiet-bi-co-dinh.png")
    for label in ("Cất vào kho", "Di chuyển", "Bán", "Xoay"):
        assert d.page.locator(f".decor-context button[aria-label^='{label}']").is_disabled()
    d.button("Đổi kiểu")
    assert d.js("s.work.fixtures.bep_nau") == "hong"
    # Tủ lạnh lấy từ kho tự vào bếp; kéo sang phòng khách thì bị trả về
    fridge = d.key_of("tu_lanh")
    old = d.spec(fridge)
    d.drag(fridge, 2, 8)
    assert d.spec(fridge) == old
    d.tap(*d.point(fridge))
    d.button("Cất vào kho")
    d.button("Kho đồ")
    d.page.locator(".decor-sheet [data-id=tu_lanh]").tap()
    assert d.js("s.plan.floor.get(Object.values(s.work.placed).filter((p) => p.furniture_id === 'tu_lanh').map((p) => p.x + ',' + p.y)[0]).type") == "kitchen"
    d.button("Lưu")
    d.page.wait_for_function(f"!{S}.decorMode", timeout=10000)
    assert d.js("s.house.fixtures") == {"bep_nau": "hong"}
    assert d.page.errors == []


def test_room_picker_zooms(house) -> None:
    d = house("biet_thu")
    d.button("Sơ đồ phòng")
    d.page.wait_for_timeout(200)
    d.page.screenshot(path=SHOTS / "390x844-9-chon-phong.png")
    small = d.page.evaluate("[...document.querySelectorAll('button.plan-room')].filter((b) => b.offsetWidth < 44 || b.offsetHeight < 44).length")
    assert small == 0
    d.page.locator("button.plan-room[title='Bếp & phòng ăn']").tap()
    d.page.wait_for_timeout(200)
    d.page.screenshot(path=SHOTS / "390x844-10-phong-to-bep.png")
    assert d.js("s.focus.id") == "bep"
    d.button("Vừa khung")
    assert d.js("s.focus") is None
    assert d.page.errors == []


def test_upgrade_preview_panel(open_house) -> None:
    d = Decor(open_house(390, 844), True)
    d.page.evaluate("""async () => {
        const { openUpgradePanel } = await import('/src/ui/housePanels.js');
        const s = __game.scene.getScene('House');
        openUpgradePanel(s.gameData, { w: 4, house: { ...s.house, ...s.house.exterior } }, s.registry.get('character'), async () => {});
    }""")
    d.page.get_by_text("Xem trước ·").tap()
    d.page.get_by_text("Giữ lại 23 món").wait_for()
    d.page.wait_for_timeout(3500)
    d.page.screenshot(path=SHOTS / "390x844-11-xem-truoc-nang-cap.png")
    assert d.page.get_by_role("button", name="Nâng cấp").is_disabled()  # người mới chưa đủ cấp
    assert d.page.errors == []


def test_balcony_gets_wet(house) -> None:
    """Đi ra ban công lúc mưa: thấy mưa rơi, server tính là ngoài trời."""
    d = house("hai_tang", 412, 915)
    d.button("Đổi tầng")
    d.page.wait_for_function(f"{S}.floor === 1 && !{S}.changing")
    d.page.evaluate(f"""() => {{
        const s = {S};
        s.env.base.weather = {{ id: 'rain', name: 'Mưa' }};
        s.pos = {{ x: 5 * 32, y: 15.6 * 32 }};
        s.trackRoom();
    }}""")
    d.page.wait_for_timeout(800)
    d.page.screenshot(path=SHOTS / "412x915-ban-cong-mua.png")
    assert d.js("s.room.type") == "balcony"
    place = d.page.evaluate("async () => (await (await import('/src/api/client.js')).api.vitals()).vitals.place")
    assert place == "outdoor"
