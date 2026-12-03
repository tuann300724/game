"""Test nhà ở: nhà tặng sẵn trên đảo riêng, nâng cấp giữ nội thất, luật đặt đồ, riêng tư, transaction hoàn tác."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.models import Character, CurrencyTransaction, FurnitureInventory, House, PlacedFurniture
from app.services.game_data import get_game_data
from app.services.house_rules import LayoutError, Spec, fit_to_template, validate_layout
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


def test_gifted_house(client: TestClient, clock: FakeClock) -> None:
    """Người mới có ngay một căn nhà to, rỗng trên đảo riêng; không còn mua lô đất."""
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


def test_upgrade_keeps_furniture(client: TestClient, clock: FakeClock) -> None:
    a, a_id = _own_house(client, clock, "tho_moc")
    give_furniture(client, a_id, {"giuong_go": 1, "ban_tron_go": 1, "binh_hoa": 1, "tranh_meo": 1})
    clock.advance(1)
    ops = [
        _place("giuong_go", "t1", 0, 0),
        _place("ban_tron_go", "t2", 4, 1),
        _place("binh_hoa", "t3", 4, 1, layer="top"),
        _place("tranh_meo", "t4", 2, 0, layer="wall"),
    ]
    r = client.put("/api/v1/houses/me/interior", headers=a, json={"ops": ops})
    assert r.status_code == 200, r.text
    before = sorted((p["furniture_id"], p["x"], p["y"], p["layer"]) for p in r.json()["house"]["placed"])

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

    # Đồ vượt giới hạn / không vừa phòng mới thì vào kho (kiểm tra hàm thuần)
    data = get_game_data()
    catalog = data.furniture.by_id()
    small = data.housing.template("go_nho").model_copy(update={"furniture_limit": 2, "room": (6, 6)})
    items = [Spec(1, "ghe_go", 0, "floor", 0, 0), Spec(2, "ghe_go", 0, "floor", 1, 0),
             Spec(3, "ghe_go", 0, "floor", 2, 0), Spec(4, "ghe_go", 0, "floor", 7, 0)]
    kept, stored = fit_to_template(items, small, catalog, data.housing.rules.wall_rows)
    assert len(kept) == 2 and len(stored) == 2
    assert 4 in [s.key for s in stored]  # món ở x=7 nằm ngoài phòng 6 ô


def test_placement_rules() -> None:
    data = get_game_data()
    catalog = data.furniture.by_id()
    tpl = data.housing.template("go_nho")  # phòng 8x6, cửa ở (4, 5)
    rows = data.housing.rules.wall_rows

    def check(*items: Spec) -> str | None:
        try:
            validate_layout(items, tpl, catalog, rows)
            return None
        except LayoutError as err:
            return err.code

    bed = Spec(1, "giuong_go", 0, "floor", 0, 0)                 # 2x3
    table = Spec(2, "ban_tron_go", 0, "floor", 4, 1)             # 2x2, có mặt để đồ
    vase = Spec(3, "binh_hoa", 0, "top", 5, 2)                   # đặt lên bàn
    rug = Spec(4, "tham_tron", 0, "rug", 2, 3)                   # thảm dưới ghế
    chair_on_rug = Spec(5, "ghe_go", 0, "floor", 2, 3)
    painting = Spec(6, "tranh_meo", 0, "wall", 0, 1)
    assert check(bed, table, vase, rug, chair_on_rug, painting) is None

    # Trùng ô
    assert check(bed, Spec(9, "ghe_go", 0, "floor", 1, 2)) == "OVERLAP"
    assert check(rug, Spec(9, "tham_ke", 0, "rug", 3, 3)) == "OVERLAP"
    # Ra ngoài phòng (kể cả khi xoay làm đổi kích thước)
    assert check(Spec(9, "giuong_go", 0, "floor", 7, 0)) == "OUT_OF_ROOM"
    assert check(Spec(9, "giuong_go", 0, "floor", 6, 0, rotation=1)) == "OUT_OF_ROOM"
    assert check(Spec(9, "giuong_go", 0, "floor", 5, 0, rotation=1)) is None
    assert check(Spec(9, "ghe_go", 0, "floor", -1, 0)) == "OUT_OF_ROOM"
    # Đồ treo tường phải ở tường, trong số hàng tường cho phép
    assert check(Spec(9, "tranh_meo", 0, "floor", 0, 0)) == "WRONG_LAYER"
    assert check(Spec(9, "tranh_meo", 0, "wall", 0, rows)) == "OUT_OF_ROOM"
    assert check(Spec(9, "ghe_go", 0, "wall", 0, 0)) == "WRONG_LAYER"
    # Đồ để bàn phải nằm trên mặt bàn/kệ
    assert check(Spec(9, "binh_hoa", 0, "top", 0, 0)) == "NO_SURFACE"
    assert check(Spec(9, "binh_hoa", 0, "floor", 0, 0)) is None  # để thẳng xuống sàn thì được
    # Không chắn cửa, không xoay đồ không xoay được, không ra tầng không tồn tại
    assert check(Spec(9, "ghe_go", 0, "floor", 4, 5)) == "BLOCKS_DOOR"
    assert check(Spec(9, "tu_quan_ao", 0, "floor", 0, 0, rotation=1)) == "BAD_ROTATION"
    assert check(Spec(9, "ghe_go", 1, "floor", 0, 0)) == "BAD_FLOOR"
    # Vượt giới hạn số đồ
    many = [Spec(i, "chong_sach", 0, "floor", i % 8, i // 8) for i in range(tpl.furniture_limit + 1)]
    assert check(*many) == "FURNITURE_LIMIT"


def test_house_is_private(client: TestClient, clock: FakeClock) -> None:
    """Nhà nằm trên đảo riêng: dù đặt quyền gì, người khác cũng không vào/lưu bút được."""
    a, _ = _own_house(client, clock, "chu_nha_b")
    house_id = client.get("/api/v1/houses/me", headers=a).json()["house"]["id"]
    b, _ = make_player(client, "ban_than")
    assert client.get(f"/api/v1/houses/{house_id}", headers=a).status_code == 200
    for access in ("friends", "public"):
        clock.advance(1)
        assert client.put("/api/v1/houses/me/access", headers=a, json={"access": access}).status_code == 200
        view = client.get(f"/api/v1/houses/{house_id}", headers=b)
        assert view.status_code == 403 and view.json()["error_code"] == "HOUSE_PRIVATE"
    blocked = client.post(f"/api/v1/houses/{house_id}/guestbook", headers=b, json={"message": "Chào!"})
    assert blocked.status_code == 403
    # API sửa luôn chỉ áp dụng cho nhà của chính mình
    edit = client.put("/api/v1/houses/me/interior", headers=b, json={"ops": []})
    assert edit.status_code == 200 and edit.json()["house"]["id"] != house_id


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
        [_place("ghe_go", "a", 6, 0), _place("giuong_go", "b", 0, 0), _place("ghe_go", "c", 1, 1)],
        # Đặt món không có trong kho
        [_place("ghe_go", "a", 6, 0), _place("sofa_xanh", "b", 0, 4)],
        # Tranh đặt xuống sàn
        [_place("ghe_go", "a", 6, 0), _place("tranh_meo", "b", 0, 0, layer="floor")],
        # Đặt 3 ghế khi kho chỉ có 2
        [_place("ghe_go", "a", 6, 0), _place("ghe_go", "b", 7, 0), _place("ghe_go", "c", 6, 2)],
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
            _place("ghe_go", "a", 6, 0),
            _place("ghe_go", "b", 7, 0),
            {"op": "move", "id": "a", "floor": 0, "layer": "floor", "x": 6, "y": 2, "rotation": 2},
            {"op": "store", "id": "b"},
        ],
        "wallpaper": "soc_hong",
    })
    assert ok.status_code == 200, ok.text
    placed = ok.json()["house"]["placed"]
    assert [(p["furniture_id"], p["x"], p["y"], p["rotation"]) for p in placed] == [("ghe_go", 6, 2, 2)]
    assert ok.json()["storage"]["ghe_go"] == 1
    assert ok.json()["house"]["beauty_score"] > 0


@pytest.mark.parametrize("bad", [{"access": "secret"}])
def test_access_validation(client: TestClient, clock: FakeClock, bad: dict) -> None:
    a, _ = _own_house(client, clock, "kiem_tra")
    assert client.put("/api/v1/houses/me/access", headers=a, json=bad).status_code == 422
    with client.session_factory() as s:
        assert s.scalars(select(House)).one().access == "private"
