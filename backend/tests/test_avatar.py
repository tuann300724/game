"""Ảnh đại diện: chỉ nhận JPEG đúng cỡ, bỏ thông tin kèm theo, đổi/gỡ, quản trị gỡ ảnh xấu."""
from __future__ import annotations

import base64

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.models import Character, CharacterAvatar, User
from app.services import avatar_service
from app.services.errors import GameError
from tests.conftest import FakeClock
from tests.test_islands import API, make_player


def seg(marker: int, body: bytes) -> bytes:
    return bytes((0xFF, marker)) + (len(body) + 2).to_bytes(2, "big") + body


def jpeg(size: tuple[int, int] = (256, 256), extra: bytes = b"", tail: bytes = b"", data: bytes = b"\x12\xff\x00\x34\xff\xd0\x56") -> bytes:
    """File JPEG tối thiểu, đúng cấu trúc."""
    frame = bytes((8,)) + size[1].to_bytes(2, "big") + size[0].to_bytes(2, "big") + bytes((1, 1, 0x11, 0))
    return (b"\xff\xd8" + seg(0xE0, b"JFIF\0\1\1\0\0\1\0\1\0\0") + extra + seg(0xDB, bytes(65)) + seg(0xC0, frame) + seg(0xC4, bytes(20))
            + seg(0xDA, bytes((1, 1, 0, 0, 63, 0))) + data + b"\xff\xd9" + tail)


def put(client: TestClient, headers: dict, raw: bytes):
    return client.put(f"{API}/profiles/me/avatar", headers=headers, json={"image": base64.b64encode(raw).decode()})


def test_upload_show_replace_remove(client: TestClient, clock: FakeClock) -> None:
    h, cid, _ = make_player(client, "co_anh")
    other, _, _ = make_player(client, "ban_be")
    assert client.get(f"{API}/characters/me", headers=h).json()["character"]["avatar"] is None
    first = put(client, h, jpeg()).json()["avatar"]
    img = client.get(f"{API}/avatars/{first}")  # thẻ <img> không gửi token đăng nhập
    assert img.status_code == 200 and img.content == jpeg() and img.headers["content-type"] == "image/jpeg"
    assert img.headers["x-content-type-options"] == "nosniff"
    assert client.get(f"{API}/characters/me", headers=h).json()["character"]["avatar"] == first
    assert client.get(f"{API}/profiles/{cid}", headers=other).json()["profile"]["character"]["avatar"] == first
    second = put(client, h, jpeg(data=b"\x01\x02")).json()["avatar"]
    assert second != first and client.get(f"{API}/avatars/{first}").status_code == 404
    assert client.delete(f"{API}/profiles/me/avatar", headers=h).json()["avatar"] is None
    assert client.get(f"{API}/avatars/{second}").status_code == 404
    with client.session_factory() as db:
        assert db.scalar(select(func.count()).select_from(CharacterAvatar)) == 0


def test_private_data_is_stripped() -> None:
    secret = b"GPS 10.95,106.82"
    dirty = jpeg(extra=seg(0xE1, b"Exif\0\0" + secret) + seg(0xFE, b"ghi chu") + seg(0xE2, b"ICC"), tail=b"<script>alert(1)</script>")
    assert avatar_service.clean_jpeg(dirty) == jpeg()


@pytest.mark.parametrize("raw,code", [
    (b"\x89PNG\r\n\x1a\n" + bytes(40), "BAD_IMAGE"), (b"<svg onload=alert(1)>" * 3, "BAD_IMAGE"), (jpeg()[:-2], "BAD_IMAGE"), (jpeg()[:60], "BAD_IMAGE"),
    (jpeg((20000, 20000)), "BAD_IMAGE_SIZE"), (jpeg((256, 128)), "BAD_IMAGE_SIZE"), (b"\xff\xd8\xff\xd9", "BAD_IMAGE"),
])
def test_rejects_other_files(raw: bytes, code: str) -> None:
    with pytest.raises(GameError) as err:
        avatar_service.clean_jpeg(raw)
    assert err.value.error_code == code


def test_rejects_bad_uploads(client: TestClient, clock: FakeClock) -> None:
    h, cid, _ = make_player(client, "pha_phach")
    assert client.put(f"{API}/profiles/me/avatar", json={"image": "AAAAAAAA"}).status_code == 401
    assert client.put(f"{API}/profiles/me/avatar", headers=h, json={"image": "không phải base64"}).json()["error_code"] == "BAD_IMAGE"
    assert put(client, h, jpeg(data=bytes(81_000))).json()["error_code"] == "IMAGE_TOO_BIG"
    assert client.put(f"{API}/profiles/me/avatar", headers=h, json={"image": "A" * 200_000}).status_code == 422
    for _ in range(6):
        last = put(client, h, jpeg())
    assert last.json()["error_code"] == "RATE_LIMITED"
    with client.session_factory() as db:
        assert db.get(Character, cid).avatar is not None


def test_admin_can_remove(client: TestClient, clock: FakeClock) -> None:
    h, cid, _ = make_player(client, "anh_xau")
    boss, boss_id, _ = make_player(client, "quan_ly")
    token = put(client, h, jpeg()).json()["avatar"]
    with client.session_factory() as db:
        uid = db.get(Character, cid).user_id
        path = f"{API}/admin/users/{uid}/avatar/remove"
        assert client.post(path, headers=boss).status_code == 403
        db.get(User, db.get(Character, boss_id).user_id).is_admin = True
        db.commit()
    assert client.post(path, headers=boss).json()["user"]["character"]["avatar"] is None
    assert client.get(f"{API}/avatars/{token}").status_code == 404
    assert client.post(path, headers=boss).json()["error_code"] == "NO_AVATAR"
