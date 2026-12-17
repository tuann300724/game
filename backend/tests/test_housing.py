"""Test nhà ở: nhà tặng sẵn trên đảo riêng, nâng cấp giữ nội thất, luật đặt đồ, riêng tư, transaction hoàn tác."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.models import Character, CurrencyTransaction, FurnitureInventory, House, PlacedFurniture
from app.services.game_data import get_game_data
from app.services.house_rules import LayoutError, Spec, validate_layout
from app.websocket.hub import hub
from tests.conftest import FakeClock, place

T = 32


def lot_front(_i: int = 0) -> dict[str, float]:
    """Điểm đứng ở sân vườn, ngay trước cửa nhà trên đảo riêng."""
    door_x, door_y = get_game_data().home.home_door()
    return {"x": door_x, "y": door_y + 16}


def make_player(client: TestClient, name: str) -> tuple[dict[str, str], int]:
    res = client.post("/api/v1/auth/register", json={"username": name, "password": "matkhau123"})
    headers = {"Authorization": f"Bearer {res.json()['access_token']}"}
    cfg = get_game_data().character
    res = client.post("/api/v1/characters", headers=headers,
                      json={"name": name.replace("_", " "), "hair_color": cfg.hair_colors[0].hex,
                            "shirt_color": cfg.shirt_colors[0].hex})
    assert res.status_code == 201, res.text
    return headers, res.json()["character"]["id"]


def set_stats(client: TestClient, char_id: int, coins: int | None = None, level: int | None = None) -> None:
    with client.session_factory() as s:
        c = s.get(Character, char_id)
        if coins is not None:
            c.coins = coins
        if level is not None:
            c.level = level
        s.commit()


def give_furniture(client: TestClient, char_id: int, items: dict[str, int]) -> None:
    with client.session_factory() as s:
        for fid, qty in items.items():
            s.add(FurnitureInventory(character_id=char_id, furniture_id=fid, quantity=qty))
        s.commit()


def walk(client: TestClient, clock: FakeClock, headers: dict[str, str], *points: dict[str, float]) -> None:
    """Đi qua các điểm hợp lệ, mỗi chặng chờ đủ lâu để không bị luật tốc độ chặn."""
    for p in points:
        clock.advance(4)
        res = client.put("/api/v1/characters/me/position", headers=headers, json=p)
        assert res.json()["accepted"] is True, (p, res.text)


def go_to_lot(client: TestClient, clock: FakeClock, headers: dict[str, str], _i: int = 0) -> dict[str, float]:
    """Từ chỗ xuất phát (trước cửa nhà) đi vài bước tới sân trước cửa."""
    walk(client, clock, headers, lot_front())
    clock.advance(1)
    return lot_front()


def buy(client: TestClient, headers: dict[str, str], pos: dict[str, float], lot: int, template: str):
    return client.post("/api/v1/houses/buy", headers=headers, json={**pos, "lot_index": lot, "template_id": template})


def test_new_house_has_basic_furniture(client: TestClient, clock: FakeClock) -> None:
    """Người mới có sẵn nội thất: ngủ được, có hòm cất đồ, cất/dời được như đồ tự mua."""
    a, _ = make_player(client, "nha_moi")
    house = client.get("/api/v1/houses/me", headers=a).json()["house"]
    wanted = sorted(f.furniture_id for f in get_game_data().housing.starting_furniture)
    assert wanted and sorted(p["furniture_id"] for p in house["placed"]) == wanted
    assert [c["furniture_id"] for c in client.get("/api/v1/storage", headers=a).json()["storage"]["containers"]] == ["hom_go"]
    assert client.post("/api/v1/characters/me/rest", headers=a, json={"mode": "sleep"}).status_code == 200
    clock.advance(5)
    bed = next(p["id"] for p in house["placed"] if p["furniture_id"] == "giuong_go")
    r = client.put("/api/v1/houses/me/interior", headers=a, json={"ops": [{"op": "store", "id": bed}]})
    assert r.status_code == 200 and r.json()["storage"] == {"giuong_go": 1}
    # Vào lại không được tặng thêm lần nữa
    assert len(client.get("/api/v1/houses/me", headers=a).json()["house"]["placed"]) == len(wanted) - 1


@pytest.mark.usefixtures("empty_house")
def test_gifted_house(client: TestClient, clock: FakeClock) -> None:
    """Người mới có ngay một căn nhà to trên đảo riêng; không còn mua lô đất."""
    a, a_id = make_player(client, "chu_nha")
    gift = get_game_data().housing.rules.starting_template
    mine = client.get("/api/v1/houses/me", headers=a).json()
    assert mine["house"]["template_id"] == gift and mine["house"]["placed"] == []
    # Thành tựu "Có nhà có cửa" mở ngay khi nhận nhà (+200 xu), không mất xu mua nhà
    start = get_game_data().character.starting_stats.coins
    assert client.get("/api/v1/characters/me", headers=a).json()["character"]["coins"] == start + 200
    with client.session_factory() as s:
        assert s.scalars(select(CurrencyTransaction).where(CurrencyTransaction.reason == "house_buy")).all() == []
        assert len(s.scalars(select(House).where(House.owner_id == a_id)).all()) == 1

    pos = go_to_lot(client, clock, a)
    assert buy(client, a, pos, 0, "go_nho").json()["error_code"] == "HOUSE_INCLUDED"
    assert client.get("/api/v1/houses/lots", headers=a).json()["lots"] == []

    # Người chơi cũ có nhà nhỏ hơn quà tặng → tự được nâng miễn phí, giữ nội thất
    b, b_id = make_player(client, "nha_cu")
    with client.session_factory() as s:
        house = s.scalars(select(House).where(House.owner_id == b_id)).one()
        house.template_id = "go_nho"
        s.add(PlacedFurniture(house_id=house.id, furniture_id="ghe_go", floor=0, layer="floor", x=1, y=1, rotation=0))
        s.commit()
        from app.models import Character as Ch
        from app.services.house_service import ensure_house

        ensure_house(s, s.get(Ch, b_id))
        s.commit()
    upgraded = client.get("/api/v1/houses/me", headers=b).json()["house"]
    assert upgraded["template_id"] == gift and [p["furniture_id"] for p in upgraded["placed"]] == ["ghe_go"]


def _place(fid: str, temp: str, x: int, y: int, layer: str = "floor", rotation: int = 0, floor: int = 0) -> dict:
    return {"op": "place", "temp_id": temp, "furniture_id": fid, "floor": floor, "layer": layer, "x": x, "y": y,
            "rotation": rotation}


def _own_house(client: TestClient, clock: FakeClock, name: str, lot: int = 0) -> tuple[dict[str, str], int]:
    headers, cid = make_player(client, name)
    set_stats(client, cid, coins=100_000)
    go_to_lot(client, clock, headers)
    return headers, cid


@pytest.mark.usefixtures("empty_house")
def test_upgrade_keeps_furniture(client: TestClient, clock: FakeClock) -> None:
    a, a_id = _own_house(client, clock, "tho_moc")
    give_furniture(client, a_id, {"giuong_go": 1, "ban_tron_go": 1, "binh_hoa": 1, "tranh_meo": 1})
    clock.advance(1)
    ops = [
        _place("giuong_go", "t1", 0, 8),
        _place("ban_tron_go", "t2", 3, 11),
        _place("binh_hoa", "t3", 3, 11, layer="top"),
        _place("tranh_meo", "t4", 2, 6, layer="wall"),
    ]
    r = client.put("/api/v1/houses/me/interior", headers=a, json={"ops": ops})
    assert r.status_code == 200, r.text
    # Phòng khách biệt thự bắt đầu ở hàng 9 thay vì 8: giữ nguyên vị trí tính từ góc phòng
    before = sorted((p["furniture_id"], p["x"], p["y"] + 1, p["layer"]) for p in r.json()["house"]["placed"])

    # Nâng cấp chỉ làm được trên đảo riêng, trước cửa nhà
    set_stats(client, a_id, level=10)
    place(client, a_id, "hub", 1040, 688)
    clock.advance(1)
    away = client.post("/api/v1/houses/me/upgrade", headers=a, json={"x": 1040, "y": 688, "template_id": "biet_thu"})
    assert away.json()["error_code"] == "WRONG_MAP"
    place(client, a_id, "home", **lot_front())
    clock.advance(1)
    up = client.post("/api/v1/houses/me/upgrade", headers=a, json={**lot_front(0), "template_id": "biet_thu"})
    assert up.status_code == 200, up.text
    body = up.json()
    assert body["house"]["template_id"] == "biet_thu"
    assert body["cost"] == 40000 - 7000  # hoàn lại 50% giá nhà đang có (Nhà hai tầng)
    after = sorted((p["furniture_id"], p["x"], p["y"], p["layer"]) for p in body["house"]["placed"])
    assert after == before and body["moved_to_storage"] == 0

    # Không "nâng cấp" xuống nhà nhỏ hơn
    clock.advance(1)
    down = client.post("/api/v1/houses/me/upgrade", headers=a, json={**lot_front(0), "template_id": "cap_bon"})
    assert down.json()["error_code"] == "NOT_AN_UPGRADE"


def test_placement_rules() -> None:
    data = get_game_data()
    catalog = data.furniture.by_id()
    tpl = data.housing.template("cap_bon")  # khách (0,8) 6x5 · bếp (6,8) 4x5 · ngủ (0,2) 7x4 · tắm (7,2) 3x4 · hiên (0,15) 10x2
    rows = data.housing.rules.wall_rows

    def check(*items: Spec) -> str | None:
        try:
            validate_layout(items, tpl, catalog, rows)
            return None
        except LayoutError as err:
            return err.code

    bed = Spec(1, "giuong_go", 0, "floor", 0, 2)                 # 2x3
    table = Spec(2, "ban_tron_go", 0, "floor", 4, 8)             # 2x2, có mặt để đồ
    vase = Spec(3, "binh_hoa", 0, "top", 5, 9)                   # đặt lên bàn
    rug = Spec(4, "tham_tron", 0, "rug", 0, 10)                  # thảm dưới ghế
    chair_on_rug = Spec(5, "ghe_go", 0, "floor", 0, 10)
    painting = Spec(6, "tranh_meo", 0, "wall", 0, 7)
    assert check(bed, table, vase, rug, chair_on_rug, painting) is None

    # Trùng ô
    assert check(bed, Spec(9, "ghe_go", 0, "floor", 1, 3)) == "OVERLAP"
    assert check(rug, Spec(9, "tham_ke", 0, "rug", 1, 10)) == "OVERLAP"
    # Ra ngoài phòng hoặc vắt qua tường giữa hai phòng (kể cả khi xoay làm đổi kích thước)
    assert check(Spec(9, "giuong_go", 0, "floor", 0, 4)) == "OUT_OF_ROOM"
    assert check(Spec(9, "giuong_go", 0, "floor", 5, 2)) is None
    assert check(Spec(9, "giuong_go", 0, "floor", 5, 2, rotation=1)) == "CROSSES_WALL"
    assert check(Spec(9, "ghe_go", 0, "floor", -1, 2)) == "OUT_OF_ROOM"
    # Đồ treo phải ở mặt tường của một phòng, không treo lên cửa
    assert check(Spec(9, "tranh_meo", 0, "floor", 0, 2)) == "WRONG_LAYER"
    assert check(Spec(9, "tranh_meo", 0, "wall", 0, 2)) == "OUT_OF_ROOM"
    assert check(Spec(9, "tranh_meo", 0, "wall", 2, 6)) == "OUT_OF_ROOM"
    assert check(Spec(9, "ghe_go", 0, "wall", 0, 0)) == "WRONG_LAYER"
    # Đồ để bàn phải nằm trên mặt bàn/kệ
    assert check(Spec(9, "binh_hoa", 0, "top", 0, 8)) == "NO_SURFACE"
    assert check(Spec(9, "binh_hoa", 0, "floor", 0, 8)) is None  # để thẳng xuống sàn thì được
    # Không chắn cửa ra vào, cửa phòng; không xoay đồ không xoay được, không ra tầng không tồn tại
    assert check(Spec(9, "ghe_go", 0, "floor", 4, 16)) == "BLOCKS_DOOR"
    assert check(Spec(9, "ghe_go", 0, "floor", 5, 11)) == "BLOCKS_DOOR"
    assert check(Spec(9, "tu_quan_ao", 0, "floor", 0, 2, rotation=1)) == "BAD_ROTATION"
    assert check(Spec(9, "ghe_go", 1, "floor", 0, 2)) == "BAD_FLOOR"
    # Đồ chuyên dụng đúng loại phòng, thiết bị cố định giữ chỗ, ban công chỉ nhận đồ ngoài trời
    assert check(Spec(9, "tu_lanh", 0, "floor", 9, 8)) is None
    assert check(Spec(9, "tu_lanh", 0, "floor", 0, 8)) == "WRONG_ROOM"
    assert check(Spec(9, "tu_guong", 0, "wall", 7, 0)) is None
    assert check(Spec(9, "tu_guong", 0, "wall", 0, 0)) == "WRONG_ROOM"
    assert check(Spec(9, "tu_lanh", 0, "floor", 7, 8)) == "FIXTURE_HERE"
    assert check(Spec(9, "cay_xuong_rong", 0, "floor", 0, 15)) is None
    assert check(Spec(9, "giuong_go", 0, "floor", 0, 15, rotation=1)) == "INDOOR_ONLY"
    # Vượt giới hạn số đồ
    many = [Spec(i, "chong_sach", 0, "floor", i, 12) for i in range(3)]
    assert check(*many) is None
    tight = tpl.model_copy(update={"furniture_limit": 2})
    with pytest.raises(LayoutError) as err:
        validate_layout([*many[:2], Spec(8, "tranh_meo", 0, "wall", 0, 0)], tight, catalog, rows)
    assert err.value.code == "FURNITURE_LIMIT"


def befriend(client: TestClient, a: dict[str, str], b: dict[str, str], b_name: str) -> None:
    assert client.post("/api/v1/friends/requests", headers=a, json={"name": b_name}).status_code == 200
    request_id = client.get("/api/v1/friends", headers=b).json()["incoming"][0]["request_id"]
    assert client.post(f"/api/v1/friends/requests/{request_id}/accept", headers=b).status_code == 200


def test_who_can_visit(client: TestClient, clock: FakeClock) -> None:
    """Mặc định chỉ bạn bè vào được; chủ nhà đổi được quyền; kết bạn chưa được đồng ý thì chưa tính."""
    a, a_id = _own_house(client, clock, "chu_nha_b")
    house = client.get("/api/v1/houses/me", headers=a).json()["house"]
    assert house["access"] == "friends"
    b, _ = make_player(client, "ban_than")
    c, _ = make_player(client, "nguoi_la")

    def codes() -> list[int]:
        clock.advance(10)
        return [client.get(f"/api/v1/houses/{house['id']}", headers=h).status_code for h in (a, b, c)]

    def open_to(access: str) -> None:
        clock.advance(1)
        assert client.put("/api/v1/houses/me/access", headers=a, json={"access": access}).status_code == 200

    assert codes() == [200, 403, 403]
    assert client.post("/api/v1/friends/requests", headers=b, json={"name": "chu nha b"}).status_code == 200
    assert codes() == [200, 403, 403]
    request_id = client.get("/api/v1/friends", headers=a).json()["incoming"][0]["request_id"]
    client.post(f"/api/v1/friends/requests/{request_id}/accept", headers=a)
    assert codes() == [200, 200, 403]
    friend = client.get("/api/v1/friends", headers=b).json()["friends"][0]
    assert friend["house"] == {"id": house["id"], "can_visit": True} and friend["online"] is False
    for h, ok in ((b, True), (c, False)):
        assert client.get(f"/api/v1/profiles/{a_id}", headers=h).json()["profile"]["house"]["can_visit"] is ok

    open_to("public")
    assert codes() == [200, 200, 200]
    open_to("private")
    assert codes() == [200, 403, 403]
    for call in (client.get(f"/api/v1/houses/{house['id']}/guestbook", headers=b),
                 client.post(f"/api/v1/houses/{house['id']}/guestbook", headers=b, json={"message": "Chào!"}),
                 client.put(f"/api/v1/houses/{house['id']}/like", headers=b)):
        assert call.status_code == 403 and call.json()["error_code"] == "HOUSE_PRIVATE"
    assert client.get("/api/v1/friends", headers=b).json()["friends"][0]["house"]["can_visit"] is False

    open_to("friends")
    client.delete(f"/api/v1/friends/{a_id}", headers=b)
    assert codes() == [200, 403, 403]


def test_guest_likes_and_signs_but_cannot_edit(client: TestClient, clock: FakeClock) -> None:
    a, _ = _own_house(client, clock, "chu_nha_c")
    b, _ = make_player(client, "khach_quy")
    befriend(client, b, a, "chu nha c")
    house_id = client.get("/api/v1/houses/me", headers=a).json()["house"]["id"]
    assert client.put(f"/api/v1/houses/{house_id}/like", headers=b).json()["likes"] == 1
    bad = get_game_data().realtime.chat.banned_words[0]
    signed = client.post(f"/api/v1/houses/{house_id}/guestbook", headers=b, json={"message": f"Nhà {bad} xinh"}).json()
    assert signed["entries"][0]["author"] == "khach quy" and bad not in signed["entries"][0]["message"].split()
    # API sửa luôn chỉ áp dụng cho nhà của chính mình
    clock.advance(5)
    edit = client.put("/api/v1/houses/me/interior", headers=b, json={"ops": []})
    assert edit.status_code == 200 and edit.json()["house"]["id"] != house_id


def _until(ws, kind: str) -> dict:
    for _ in range(40):
        if (msg := ws.receive_json()).get("type") == kind:
            return msg
    raise AssertionError(f"Không nhận được gói {kind}")


def test_visit_realtime(client: TestClient, clock: FakeClock, monkeypatch: pytest.MonkeyPatch) -> None:
    """Chủ và khách thấy nhau theo tầng, chat chung cả nhà, khách lên lầu được, đóng cửa thì khách về chỗ cũ."""
    monkeypatch.setattr(hub, "session_factory", client.session_factory)
    a, a_id = _own_house(client, clock, "chu_nha_d")
    b, b_id = make_player(client, "khach_choi")
    befriend(client, b, a, "chu nha d")
    place(client, b_id, "hub", 1040, 688)
    house_id = client.get("/api/v1/houses/me", headers=a).json()["house"]["id"]
    room = f"house:{house_id}"
    with client.websocket_connect("/ws") as wa, client.websocket_connect("/ws") as wb:
        for ws, h in ((wa, a), (wb, b)):
            ws.send_json({"type": "auth", "token": h["Authorization"].split()[1]})
            _until(ws, "welcome")
            ws.send_json({"type": "scene", "scene": room, "x": 208, "y": 432})
            assert _until(ws, "room")["room"] == room
        client.get(f"/api/v1/houses/{house_id}", headers=b)
        assert _until(wa, "visitor")["name"] == "khach choi"
        owner, guest = hub.peers[a_id], hub.peers[b_id]
        client.portal.call(hub.tick)
        assert guest.visible == {a_id} and owner.visible == {b_id}

        up = client.post("/api/v1/houses/me/floor", headers=b, json={"floor": 1})
        assert up.status_code == 200 and (guest.house_floor, guest.x) == (1, up.json()["x"]) and owner.house_floor == 0
        client.portal.call(hub.tick)
        assert guest.visible == owner.visible == set()
        wb.send_json({"type": "chat", "text": "Nhà đẹp quá!"})
        assert _until(wa, "chat")["text"] == "Nhà đẹp quá!" and room not in hub.history
        # Khách không dùng được kho và thiết bị của chủ nhà
        assert client.post("/api/v1/houses/me/fixtures/bep_nau/use", headers=b, json={}).json()["error_code"] == "NOT_AT_HOME"

        clock.advance(5)
        client.put("/api/v1/houses/me/interior", headers=a, json={"ops": [], "lights_on": False})
        assert _until(wb, "house_changed")["house_id"] == house_id

        clock.advance(5)
        client.put("/api/v1/houses/me/access", headers=a, json={"access": "private"})
        _until(wb, "house_closed")
        assert (guest.scene, guest.x, guest.y) == ("island", 1040, 688) and owner.scene == room
        wb.send_json({"type": "scene", "scene": room, "x": 208, "y": 432})
        _until(wb, "house_closed")
        assert guest.scene == "island"


@pytest.mark.usefixtures("empty_house")
def test_save_is_atomic(client: TestClient, clock: FakeClock) -> None:
    a, a_id = _own_house(client, clock, "nha_trang_tri")
    give_furniture(client, a_id, {"ghe_go": 2, "giuong_go": 1, "tranh_meo": 1})

    def snapshot() -> tuple[list, dict]:
        with client.session_factory() as s:
            placed = sorted((p.furniture_id, p.x, p.y) for p in s.scalars(select(PlacedFurniture)))
            storage = {r.furniture_id: r.quantity for r in s.scalars(select(FurnitureInventory))}
        return placed, storage

    before = snapshot()
    bad_batches = [
        # 2 thao tác hợp lệ, thao tác thứ 3 đè lên giường
        [_place("ghe_go", "a", 10, 9), _place("giuong_go", "b", 0, 8), _place("ghe_go", "c", 1, 9)],
        # Đặt món không có trong kho
        [_place("ghe_go", "a", 10, 9), _place("sofa_xanh", "b", 0, 12)],
        # Tranh đặt xuống sàn
        [_place("ghe_go", "a", 10, 9), _place("tranh_meo", "b", 0, 8, layer="floor")],
        # Đặt 3 ghế khi kho chỉ có 2
        [_place("ghe_go", "a", 10, 9), _place("ghe_go", "b", 11, 9), _place("ghe_go", "c", 10, 11)],
    ]
    for ops in bad_batches:
        clock.advance(1)
        r = client.put("/api/v1/houses/me/interior", headers=a, json={"ops": ops, "wallpaper": "soc_hong"})
        assert r.status_code == 409, r.text
        assert snapshot() == before  # không có gì thay đổi
    house = client.get("/api/v1/houses/me", headers=a).json()["house"]
    assert house["interior"]["wallpaper"] == "kem_tron"  # đổi giấy dán tường cũng bị hoàn tác

    # Lô hợp lệ: đặt, rồi di chuyển và cất bằng temp id trong cùng một lần lưu
    clock.advance(1)
    ok = client.put("/api/v1/houses/me/interior", headers=a, json={
        "ops": [
            _place("ghe_go", "a", 10, 9),
            _place("ghe_go", "b", 11, 9),
            {"op": "move", "id": "a", "floor": 0, "layer": "floor", "x": 10, "y": 11, "rotation": 2},
            {"op": "store", "id": "b"},
        ],
        "wallpaper": "soc_hong",
    })
    assert ok.status_code == 200, ok.text
    placed = ok.json()["house"]["placed"]
    assert [(p["furniture_id"], p["x"], p["y"], p["rotation"]) for p in placed] == [("ghe_go", 10, 11, 2)]
    assert ok.json()["storage"]["ghe_go"] == 1
    assert ok.json()["house"]["beauty_score"] > 0


@pytest.mark.parametrize("bad", [{"access": "secret"}])
def test_access_validation(client: TestClient, clock: FakeClock, bad: dict) -> None:
    a, _ = _own_house(client, clock, "kiem_tra")
    assert client.put("/api/v1/houses/me/access", headers=a, json=bad).status_code == 422
    with client.session_factory() as s:
        assert s.scalars(select(House)).one().access == "friends"


@pytest.mark.usefixtures("empty_house")
def test_sell_furniture_in_save(client: TestClient, clock: FakeClock) -> None:
    """Bán nội thất nằm trong cùng lần Lưu: chỉ bán được món trong kho, lỗi thì hoàn tác cả xu."""
    h, cid = make_player(client, "ban_do")
    give_furniture(client, cid, {"giuong_go": 1})
    set_stats(client, cid, coins=100)
    sell = {"op": "sell", "furniture_id": "giuong_go"}

    def save(*ops: dict):
        clock.advance(5)
        return client.put("/api/v1/houses/me/interior", headers=h, json={"ops": list(ops)})

    res = save(sell, sell)
    assert res.status_code == 409 and res.json()["error_code"] == "NOT_OWNED"
    placed = save(_place("giuong_go", "a", 0, 8)).json()["house"]["placed"][0]["id"]
    assert save(sell).status_code == 409  # đang bày, chưa cất
    body = save({"op": "store", "id": placed}, sell).json()
    assert body["house"]["placed"] == [] and body["storage"] == {} and body["character"]["coins"] == 250
