"""3 bài test chính của giai đoạn 1: đăng ký, đăng nhập, lưu vị trí."""
from __future__ import annotations

from fastapi.testclient import TestClient

from app.services.game_data import get_game_data
from tests.conftest import FakeClock


def _register(client: TestClient, username: str = "be_meo", password: str = "matkhau123") -> str:
    res = client.post("/api/v1/auth/register", json={"username": username, "password": password})
    assert res.status_code == 201, res.text
    return res.json()["access_token"]


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_register(client: TestClient) -> None:
    res = client.post("/api/v1/auth/register", json={"username": "Be_Meo", "password": "matkhau123"})
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["ok"] is True
    assert body["access_token"]
    assert body["user"]["username"] == "be_meo"  # được chuẩn hóa về chữ thường
    assert body["user"]["has_character"] is False

    # Trùng tên (không phân biệt hoa thường) -> 409
    dup = client.post("/api/v1/auth/register", json={"username": "BE_MEO", "password": "khac12345"})
    assert dup.status_code == 409
    assert dup.json()["error_code"] == "USERNAME_TAKEN"

    # Tên đăng nhập có ký tự lạ / mật khẩu quá ngắn -> 422
    bad = client.post("/api/v1/auth/register", json={"username": "bé mèo", "password": "123"})
    assert bad.status_code == 422
    assert bad.json()["error_code"] == "VALIDATION_ERROR"


def test_login(client: TestClient) -> None:
    _register(client)

    ok = client.post("/api/v1/auth/login", json={"username": "be_meo", "password": "matkhau123"})
    assert ok.status_code == 200, ok.text
    token = ok.json()["access_token"]
    me = client.get("/api/v1/auth/me", headers=_auth(token))
    assert me.status_code == 200
    assert me.json()["username"] == "be_meo"

    wrong = client.post("/api/v1/auth/login", json={"username": "be_meo", "password": "saimatkhau"})
    assert wrong.status_code == 401
    assert wrong.json()["error_code"] == "INVALID_CREDENTIALS"

    # Token giả -> 401
    fake = client.get("/api/v1/auth/me", headers=_auth("abc.def.ghi"))
    assert fake.status_code == 401


def test_save_position(client: TestClient, clock: FakeClock) -> None:
    data = get_game_data()
    token = _register(client)
    cfg = data.character
    created = client.post(
        "/api/v1/characters",
        json={"name": "Mèo Mướp", "hair_color": cfg.hair_colors[0].hex, "shirt_color": cfg.shirt_colors[0].hex},
        headers=_auth(token),
    )
    assert created.status_code == 201, created.text
    char = created.json()["character"]
    spawn = data.home.spawn  # người mới bắt đầu trước cửa nhà trên đảo riêng
    assert (char["x"], char["y"], char["map_id"]) == (spawn.x, spawn.y, "home")

    # Đi 40px sang phải sau 2 giây -> hợp lệ
    clock.advance(2)
    target = {"x": spawn.x + 40, "y": spawn.y}
    res = client.put("/api/v1/characters/me/position", json=target, headers=_auth(token))
    assert res.status_code == 200, res.text
    assert res.json()["accepted"] is True

    # Vào lại game (GET) phải đứng đúng chỗ cũ
    me = client.get("/api/v1/characters/me", headers=_auth(token)).json()["character"]
    assert (me["x"], me["y"]) == (target["x"], target["y"])

    # Lưu liên tục trong thời gian cooldown -> 429
    spam = client.put("/api/v1/characters/me/position", json=target, headers=_auth(token))
    assert spam.status_code == 429
    assert spam.json()["error_code"] == "COOLDOWN"

    # Dịch chuyển tức thời qua nửa bản đồ -> bị từ chối, giữ vị trí cũ
    clock.advance(2)
    tele = client.put(
        "/api/v1/characters/me/position", json={"x": 47 * 32 + 16, "y": 14 * 32 + 16}, headers=_auth(token)
    )
    assert tele.status_code == 200
    assert tele.json()["accepted"] is False
    assert (tele.json()["x"], tele.json()["y"]) == (target["x"], target["y"])

    # Bước xuống biển (góc bản đồ) -> bị từ chối
    clock.advance(30)
    sea = client.put("/api/v1/characters/me/position", json={"x": 5, "y": 5}, headers=_auth(token))
    assert sea.json()["accepted"] is False


def test_character_gender_and_body_type(client: TestClient) -> None:
    data = get_game_data()
    hair = data.character.hair_colors[0].hex
    shirt = data.character.shirt_colors[0].hex

    t1 = _register(client, "be_meo_1")
    bad_gender = client.post(
        "/api/v1/characters",
        json={"name": "Meo 1", "hair_color": hair, "shirt_color": shirt, "gender": "alien", "body_type": "normal"},
        headers=_auth(t1),
    )
    assert bad_gender.status_code == 422
    assert bad_gender.json()["error_code"] == "INVALID_GENDER"

    bad_body = client.post(
        "/api/v1/characters",
        json={"name": "Meo 1", "hair_color": hair, "shirt_color": shirt, "gender": "female", "body_type": "giant"},
        headers=_auth(t1),
    )
    assert bad_body.status_code == 422
    assert bad_body.json()["error_code"] == "INVALID_BODY_TYPE"

    ok = client.post(
        "/api/v1/characters",
        json={"name": "Meo Xinh", "hair_color": hair, "shirt_color": shirt, "gender": "female", "body_type": "chubby"},
        headers=_auth(t1),
    )
    assert ok.status_code == 201, ok.text
    ch = ok.json()["character"]
    assert ch["gender"] == "female"
    assert ch["body_type"] == "chubby"

    me = client.get("/api/v1/characters/me", headers=_auth(t1))
    assert me.status_code == 200
    assert me.json()["character"]["gender"] == "female"
    assert me.json()["character"]["body_type"] == "chubby"


def test_pixel_look(client: TestClient) -> None:
    """Ngoại hình pixel: chọn lúc tạo, giá trị lạ bị từ chối."""
    cfg = get_game_data().character
    token = _register(client, "be_pixel")
    base = {"name": "Be Pixel", "hair_color": cfg.hair_colors[0].hex, "shirt_color": cfg.shirt_colors[0].hex}
    for bad in ({"headwear": "vuong_mien_gia"}, {"hack": "none"}):
        res = client.post("/api/v1/characters", json={**base, "look": bad}, headers=_auth(token))
        assert res.status_code == 422 and res.json()["error_code"] == "INVALID_LOOK"
    look = {"headwear": "cat_black", "shoes": "pink", "face": "wink"}
    res = client.post("/api/v1/characters", headers=_auth(token),
                      json={**base, "hair_style": "twintails", "outfit": "hoodie_cat", "look": look})
    assert res.status_code == 201, res.text
    ch = res.json()["character"]
    assert (ch["hair_style"], ch["outfit"], ch["look"]) == ("twintails", "hoodie_cat", look)
    gone = client.put("/api/v1/characters/me/appearance", json=base, headers=_auth(token))
    assert gone.status_code in (404, 405)  # không còn đường đổi ngoại hình tự do


def test_gendered_choices_at_creation(client: TestClient) -> None:
    """Nam, nữ có tóc, mặt, quần áo riêng; trung tính chọn được cả hai."""
    cfg = get_game_data().character
    base = {"hair_color": cfg.hair_colors[0].hex, "shirt_color": cfg.shirt_colors[0].hex}
    for gender in ("female", "male"):
        for slot in ("hair_style", "outfit", "bottom"):
            assert sum(o.suits(gender) and not o.shop_only for o in cfg.wear_options(slot)) >= 6
    headers = _auth(_register(client, "gioitinh1"))
    wrong = [{"gender": "male", "hair_style": "twintails"}, {"gender": "male", "outfit": "dress"},
             {"gender": "male", "look": {"bottom": "skirt_pink"}}, {"gender": "female", "look": {"face": "smirk"}}]
    for body in wrong:
        res = client.post("/api/v1/characters", json={"name": "Meo Thu", **base, **body}, headers=headers)
        assert res.json()["error_code"] == "WRONG_GENDER", body
    ok = client.post("/api/v1/characters", headers=headers, json={
        "name": "Meo Thu", **base, "gender": "neutral", "hair_style": "twintails", "outfit": "suit", "look": {"face": "smirk"}})
    assert ok.status_code == 201
