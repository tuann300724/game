"""Nhà chia phòng: mẫu nhà, thiết bị cố định, nâng cấp, chuyển nhà cũ, cầu thang, ban công."""
from __future__ import annotations

from collections import Counter

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.models import CharacterVitals, FurnitureInventory, House, HouseLayout, PlacedFurniture, StorageContainer, StorageItem
from app.services import environment, house_service
from app.services.game_data import get_game_data
from app.services.house_rules import Spec, fit_legacy, fit_to_template, plan_of, room_of, validate_layout
from app.services.inventory_service import add_item
from app.websocket.hub import hub
from tests.conftest import FakeClock
from tests.test_housing import _place, give_furniture, go_to_lot, make_player, set_stats

INTERIOR = "/api/v1/houses/me/interior"


def cfg():
    data = get_game_data()
    return data.housing, data.furniture.by_id(), data.housing.rules.wall_rows


# ---------- Mẫu nhà ----------
def test_bigger_houses_have_bigger_rooms() -> None:
    housing, _, rows = cfg()
    tiers = sorted(housing.templates, key=lambda t: t.tier)
    assert [t.id for t in tiers] == ["go_nho", "cap_bon", "hai_tang", "biet_thu"]
    biggest = []
    for t in tiers:
        area = {}
        for f in t.floors:
            for r in f.rooms:
                area[r.type] = max(area.get(r.type, 0), r.rect[2] * r.rect[3])
        assert {"kitchen", "bathroom", "balcony", "bedroom"} <= set(area)
        kinds = Counter(f.type for _, f in t.fixtures().values())
        assert all(kinds[k] for k in ("stove", "sink", "toilet", "shower"))
        biggest.append(area)
    for small, big in zip(biggest, biggest[1:], strict=False):
        for kind in ("kitchen", "bathroom", "bedroom", "balcony"):
            assert small[kind] < big[kind], kind


def test_every_room_is_reachable() -> None:
    """Đi từ cửa ra vào, qua cửa phòng và cầu thang, tới được mọi phòng và đứng cạnh được mọi thiết bị."""
    housing, _, rows = cfg()
    for t in housing.templates:
        seen, todo = set(), [(0, t.exit)]
        while todo:
            floor, c = todo.pop()
            plan = plan_of(t, floor, rows)
            if (floor, c) in seen or c not in plan.floor_cells or c in plan.fixture_cells:
                continue
            seen.add((floor, c))
            spec, (x, y) = t.floors[floor], c
            joined = {frozenset(p) for p in spec.open}
            gates = {frozenset(((d.x - 1, d.y), (d.x, d.y))) if d.dir == "v" else frozenset(((d.x, d.y - rows - 1), (d.x, d.y)))
                     for d in spec.doors}
            for n in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1), (x, y + rows + 1), (x, y - rows - 1)):
                other = plan.floor_cells.get(n)
                near = abs(n[0] - x) + abs(n[1] - y) == 1
                same = other and near and (other is plan.floor_cells[c] or frozenset((other.id, plan.floor_cells[c].id)) in joined)
                if same or frozenset((c, n)) in gates:
                    todo.append((floor, n))
            for s in spec.fixtures:
                if s.to is not None and c == (s.x, s.y + 2):
                    back = t.stairs(s.to, floor)
                    todo.append((s.to, (back.x, back.y + 2)))
        for i, f in enumerate(t.floors):
            plan = plan_of(t, i, rows)
            assert {c for c in plan.floor_cells if c not in plan.fixture_cells} == {c for fl, c in seen if fl == i}, (t.id, i)
            for s in f.fixtures:
                h = t.fixture_size(s.type)[1]
                assert (i, (s.x, s.y + h)) in seen, (t.id, s.id)


# ---------- Dời đồ ----------
def test_upgrade_moves_items_to_matching_rooms() -> None:
    housing, catalog, rows = cfg()
    small, big = housing.template("cap_bon"), housing.template("biet_thu")
    items = [Spec(1, "giuong_go", 0, "floor", 0, 2), Spec(2, "tu_lanh", 0, "floor", 9, 8), Spec(3, "ban_tron_go", 0, "floor", 4, 8),
             Spec(4, "binh_hoa", 0, "top", 5, 9), Spec(5, "tu_guong", 0, "wall", 7, 0), Spec(6, "ghe_go", 0, "floor", 0, 15),
             Spec(7, "tranh_meo", 0, "wall", 1, 0), Spec(8, "vuon_den", 0, "garden", 2, 0), Spec(9, "tham_ke", 0, "rug", 0, 10)]
    validate_layout(items, small, catalog, rows)
    kept, stored = fit_to_template(items, small, big, catalog, rows)
    assert stored == []
    validate_layout(kept, big, catalog, rows)
    by = {s.key: s for s in kept}
    types = {k: room_of(s, big, rows).type for k, s in by.items() if s.layer != "garden"}
    assert types == {1: "bedroom", 2: "kitchen", 3: "living", 4: "living", 5: "bathroom", 6: "balcony", 7: "bedroom", 9: "living"}
    # Giữ vị trí tính từ góc phòng; lọ hoa đi theo bàn
    x, y, _, _ = room_of(by[1], big, rows).rect
    assert (by[1].x, by[1].y) == (x, y)
    assert (by[4].x - by[3].x, by[4].y - by[3].y) == (1, 1)


def test_items_without_room_go_to_storage() -> None:
    housing, catalog, rows = cfg()
    target = housing.template("go_nho").model_copy(update={"furniture_limit": 6})
    items = [Spec(i, "ghe_go", 0, "floor", i, 13) for i in range(5)] + [Spec(10 + i, "tu_lanh", 0, "floor", i, 3) for i in range(6)]
    kept, stored = fit_to_template(items, housing.template("hai_tang"), target, catalog, rows)
    assert sorted(s.key for s in kept + stored) == sorted(s.key for s in items)
    assert len(kept) == 6 and stored
    validate_layout(kept, target, catalog, rows)


@pytest.mark.parametrize(("template_id", "w", "h", "floors"),
                         [("go_nho", 8, 6, 1), ("cap_bon", 10, 7, 1), ("hai_tang", 10, 8, 2), ("biet_thu", 14, 10, 2)])
def test_legacy_fit_never_loses_items(template_id: str, w: int, h: int, floors: int) -> None:
    """Nhà cũ chật kín đủ loại đồ: mỗi món vẫn ở đúng một nơi, hòm kho luôn được giữ lại."""
    housing, catalog, rows = cfg()
    t = housing.template(template_id)
    items, kinds = [], ["hom_go", "ghe_go", "cay_xuong_rong", "gau_bong", "den_cay", "tu_nho"]
    for i in range(min(t.furniture_limit, w * h * floors // 2)):
        items.append(Spec(i, kinds[i % 6], i * 2 // (w * h), "floor", i * 2 % w, i * 2 // w % h))
    kept, stored = fit_legacy(items, t, catalog, rows)
    assert sorted(s.key for s in kept + stored) == [s.key for s in items]
    assert not [s for s in stored if catalog[s.furniture_id].storage]
    validate_layout(kept, t, catalog, rows)


def test_legacy_house_converted_without_losing_anything(client: TestClient) -> None:
    """Nhà 2 tầng bản cũ (mỗi tầng một phòng 10x8): chuyển xong đủ món, hàng trong hòm còn nguyên, chạy lại không đổi gì."""
    _, cid = make_player(client, "nha_doi_cu")
    old = [("hom_go", 0, "floor", 9, 2, 0), ("ke_sach", 0, "floor", 1, 0, 0), ("chong_sach", 0, "top", 1, 0, 0),
           ("tranh_nui", 0, "wall", 4, 0, 0), ("ban_tron_go", 0, "floor", 4, 2, 2), ("binh_hoa", 0, "top", 4, 3, 0),
           ("ghe_go", 0, "floor", 6, 2, 1), ("giuong_go", 1, "floor", 0, 0, 0), ("tham_tron", 1, "rug", 2, 1, 0),
           ("ban_hoc", 1, "floor", 7, 0, 0), ("den_ban", 1, "top", 8, 0, 0), ("vuon_den", 0, "garden", 1, 0, 0)]
    with client.session_factory() as s:
        house = s.scalars(select(House).where(House.owner_id == cid)).one()
        for p in s.scalars(select(PlacedFurniture).where(PlacedFurniture.house_id == house.id)):
            s.delete(p)
        rows = [PlacedFurniture(house_id=house.id, furniture_id=f, floor=fl, layer=la, x=x, y=y, rotation=r) for f, fl, la, x, y, r in old]
        s.add_all(rows)
        s.flush()
        chest = StorageContainer(house_id=house.id, placed_id=rows[0].id, furniture_id="hom_go")
        s.add(chest)
        s.flush()
        s.add(StorageItem(container_id=chest.id, item_code="crop_pumpkin", quantity=7))
        s.add(HouseLayout(house_id=house.id, slot=1, name="Cũ", data={"items": [
            {"furniture_id": "giuong_go", "floor": 1, "layer": "floor", "x": 0, "y": 0, "rotation": 0}]}))
        s.commit()
        ids = {r.id: r.furniture_id for r in rows}
        assert house_service.convert_legacy_houses(s) == (1, 0)
    with client.session_factory() as s:
        after = list(s.scalars(select(PlacedFurniture)))
        assert {r.id: r.furniture_id for r in after} == ids
        assert all(r.room_id for r in after if r.layer != "garden")
        by = {r.furniture_id: r for r in after}
        assert (by["giuong_go"].room_id, by["ban_hoc"].room_id, by["hom_go"].room_id) == ("ngu_1", "ngu_2", "khach")
        assert s.scalars(select(FurnitureInventory)).all() == []
        assert [(i.item_code, i.quantity) for i in s.scalars(select(StorageItem))] == [("crop_pumpkin", 7)]
        layout = s.scalars(select(HouseLayout)).one().data
        assert layout["version"] == house_service.LAYOUT_VERSION and layout["items"][0]["y"] == 2
        assert house_service.convert_legacy_houses(s) == (0, 0)


def test_upgrade_preview_matches_upgrade(client: TestClient, clock: FakeClock) -> None:
    h, cid = make_player(client, "xem_truoc")
    set_stats(client, cid, coins=100_000, level=10)
    pos = go_to_lot(client, clock, h)
    before = client.get("/api/v1/houses/me", headers=h).json()["house"]
    plan = client.get("/api/v1/houses/me/upgrade-preview", headers=h, params={"template_id": "biet_thu"}).json()
    assert plan["cost"] == 33_000 and plan["can_afford"] and plan["level_ok"]
    assert sorted(k["id"] for k in plan["kept"] + plan["stored"]) == sorted(p["id"] for p in before["placed"])
    assert next(k for k in plan["kept"] if k["furniture_id"] == "giuong_go")["to"] == "Phòng ngủ chính · Tầng 2"
    assert client.get("/api/v1/houses/me", headers=h).json()["house"] == before  # chỉ xem, chưa đổi gì
    clock.advance(1)
    res = client.post("/api/v1/houses/me/upgrade", headers=h, json={**pos, "template_id": "biet_thu"}).json()
    assert res["moved_to_storage"] == len(plan["stored"]) == 0
    assert sorted(p["id"] for p in res["house"]["placed"]) == sorted(k["id"] for k in plan["kept"])
    clock.advance(1)
    r = client.get("/api/v1/houses/me/upgrade-preview", headers=h, params={"template_id": "go_nho"})
    assert r.json()["error_code"] == "NOT_AN_UPGRADE"


# ---------- Thiết bị cố định ----------
def test_fixtures_are_locked_but_can_change_skin(client: TestClient, clock: FakeClock) -> None:
    h, cid = make_player(client, "thiet_bi")
    give_furniture(client, cid, {"tu_lanh": 1})

    def save(**body):
        clock.advance(1)
        return client.put(INTERIOR, headers=h, json={"ops": [], **body})

    for op in ("store", "move"):
        assert save(ops=[{"op": op, "id": "fx:bep_nau", "x": 5, "y": 4}]).json()["error_code"] == "FIXTURE_LOCKED"
    assert save(ops=[_place("tu_lanh", "a", 2, 2)]).json()["error_code"] == "FIXTURE_HERE"
    assert save(ops=[_place("tu_lanh", "a", 0, 12)]).json()["error_code"] == "WRONG_ROOM"
    assert save(fixtures={"bep_nau": "hong"}).json()["house"]["fixtures"] == {"bep_nau": "hong"}
    assert save(fixtures={"bep_nau": "khong_co"}).json()["error_code"] == "INVALID_STYLE"
    assert save(fixtures={"lo_suoi": "hong"}).json()["error_code"] == "UNKNOWN_FIXTURE"
    house = client.get("/api/v1/houses/me", headers=h).json()["house"]
    assert house["fixtures"] == {"bep_nau": "hong"}
    ids = {t["id"] for t in client.get("/api/v1/houses/templates", headers=h).json()["templates"]}
    assert len(ids) == 4


def set_vitals(client: TestClient, cid: int, **values: float) -> None:
    with client.session_factory() as s:
        row = s.get(CharacterVitals, cid)
        for k, v in values.items():
            setattr(row, k, v)
        s.commit()


def test_devices_have_cooldown_and_effects(client: TestClient, clock: FakeClock) -> None:
    h, cid = make_player(client, "tam_nuoc_am")

    def use(fixture: str, **body):
        clock.advance(1)
        return client.post(f"/api/v1/houses/me/fixtures/{fixture}/use", headers=h, json=body)

    client.get("/api/v1/characters/me/vitals", headers=h)
    set_vitals(client, cid, wetness=80, body_temp=35, stamina=30)
    after = use("sen").json()["vitals"]
    assert after["wetness"] == 0 and after["body_temp"] > 36 and after["stamina"] >= 35
    r = use("sen")
    assert r.json()["error_code"] == "DEVICE_COOLDOWN" and 500 < r.json()["details"]["retry_after"] < 600
    clock.advance(600)
    assert use("sen").status_code == 200
    assert use("wc").json()["error_code"] == "NOT_USABLE"
    assert use("khong_co").json()["error_code"] == "UNKNOWN_FIXTURE"
    # Bếp: cần nguyên liệu, ấm người, trừ đúng một món; nấu hụt thì không mất lượt
    assert use("bep_nau").json()["error_code"] == "NOT_COOKABLE"
    assert use("bep_nau", item_code="crop_pumpkin").json()["error_code"] == "NOT_ENOUGH_ITEMS"
    with client.session_factory() as s:
        add_item(s, cid, "crop_pumpkin", 2)
        s.commit()
    set_vitals(client, cid, body_temp=35.5, stamina=10)
    cooked = use("bep_nau", item_code="crop_pumpkin").json()
    assert cooked["inventory"] == [{"item_code": "crop_pumpkin", "quantity": 1}]
    assert cooked["vitals"]["body_temp"] > 36 and cooked["vitals"]["stamina"] > 25
    assert use("bep_nau", item_code="crop_pumpkin").json()["error_code"] == "DEVICE_COOLDOWN"


def test_bed_bonus_has_cooldown(client: TestClient, clock: FakeClock) -> None:
    h, cid = make_player(client, "ngu_ngon")
    client.get("/api/v1/characters/me/vitals", headers=h)
    set_vitals(client, cid, stamina=10)
    rest = lambda mode: client.post("/api/v1/characters/me/rest", headers=h, json={"mode": mode}).json()["vitals"]["stamina"]  # noqa: E731
    bonus = get_game_data().housing.bed_use.stamina
    assert rest("sleep") == pytest.approx(10 + bonus)
    rest("idle")
    assert rest("sleep") == pytest.approx(10 + bonus)  # nằm xuống lần nữa ngay không được cộng thêm


# ---------- Cầu thang & ban công ----------
def test_stairs_and_balcony_rain(client: TestClient, clock: FakeClock, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(hub, "session_factory", client.session_factory)
    monkeypatch.setattr(environment.WeatherTimeline, "weather_at", lambda *_: "rain")
    h, cid = make_player(client, "di_cau_thang")
    house_id = client.get("/api/v1/houses/me", headers=h).json()["house"]["id"]
    floor = lambda n: client.post("/api/v1/houses/me/floor", headers=h, json={"floor": n})  # noqa: E731
    wet = lambda: client.get("/api/v1/characters/me/vitals", headers=h).json()["vitals"]  # noqa: E731
    with client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "auth", "token": h["Authorization"].split()[1]})
        assert ws.receive_json()["type"] == "welcome"
        assert floor(1).json()["error_code"] == "NOT_AT_HOME"
        ws.send_json({"type": "scene", "scene": f"house:{house_id}", "x": 208, "y": 432})
        while ws.receive_json().get("room_name") != "Trong nhà":
            pass
        peer = hub.peers[cid]
        up = floor(1).json()
        assert (up["floor"], up["x"], up["y"]) == (1, 7.5 * 32, 11.5 * 32) and peer.house_floor == 1
        assert floor(1).json()["error_code"] == "SAME_FLOOR" and floor(2).json()["error_code"] == "BAD_FLOOR"
        # Vòi sen ở tầng này: đứng xa không dùng được
        use = client.post("/api/v1/houses/me/fixtures/bep_nau/use", headers=h, json={"item_code": "crop_pumpkin"})
        assert use.json()["error_code"] == "TOO_FAR"
        set_vitals(client, cid, wetness=0)
        clock.advance(60)
        assert wet()["wetness"] == 0 and wet()["place"] == "indoor"
        peer.x, peer.y = 3.5 * 32, 15.5 * 32  # ra ban công
        clock.advance(1)
        wet()
        clock.advance(120)
        assert wet()["wetness"] > 0 and wet()["place"] == "outdoor"  # ướt nhanh hay chậm tùy kiểu mưa của giờ đang chạy
        peer.x, peer.y = 7.5 * 32, 11.5 * 32  # vào lại trong nhà
        clock.advance(1)
        assert wet()["place"] == "indoor"


@pytest.mark.parametrize("target", ["cap_bon", "biet_thu"])
def test_relocated_furniture_keeps_paths_open(target: str) -> None:
    """Đồ máy tự xếp không chắn cửa, cầu thang hay chỗ đứng trước thiết bị (bếp nhà gỗ nhỏ quá chật nên không xét)."""
    housing, catalog, rows = cfg()
    items = [Spec(i, s.furniture_id, s.floor, s.layer, s.x, s.y, s.rotation) for i, s in enumerate(housing.starting_furniture)]
    template = housing.template(target)
    kept, stored = fit_to_template(items, housing.template("hai_tang"), template, catalog, rows)
    assert len(kept) + len(stored) == len(items)
    validate_layout(kept, template, catalog, rows)
    for floor, spec in enumerate(template.floors):
        plan = plan_of(template, floor, rows)
        taken = {(s.x + dx, s.y + dy) for s in kept if s.floor == floor and s.layer == "floor"
                 for dx in range(catalog[s.furniture_id].size[0]) for dy in range(catalog[s.furniture_id].size[1])}
        assert all(plan.walkable(taken, r) for r in spec.rooms), [(s.furniture_id, s.x, s.y) for s in kept if s.floor == floor]
