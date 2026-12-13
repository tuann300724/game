"""Thông báo, hộp quà và chỉnh từng loại kinh nghiệm từ trang quản trị."""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.models import AdminAudit, Character, CurrencyTransaction, Gift
from app.services import house_service, inventory_service, wardrobe_service
from app.services.game_data import get_game_data
from app.websocket.hub import hub
from tests.conftest import FakeClock
from tests.test_admin import API, admin_headers, make_character, register, user_id


def player(client: TestClient, name: str) -> tuple[dict[str, str], int]:
    token = register(client, name)
    make_character(client, token, name.replace("_", " ").title())
    return {"Authorization": f"Bearer {token}"}, user_id(client, name)


def coins_of(client: TestClient, h: dict[str, str]) -> int:
    return client.get(f"{API}/characters/me", headers=h).json()["character"]["coins"]


def bag(client: TestClient, h: dict[str, str]) -> dict[str, int]:
    return {i["item_code"]: i["quantity"] for i in client.get(f"{API}/inventory", headers=h).json()["items"]}


def news(client: TestClient, h: dict[str, str]) -> dict:
    return client.get(f"{API}/news", headers=h).json()


def test_players_cannot_use_admin_routes(client: TestClient) -> None:
    h, uid = player(client, "nguoi_choi")
    gift = {"message": "tự tặng", "coins": 999}
    for path, body in ((f"/admin/users/{uid}/gift", gift), ("/admin/gifts", {**gift, "target": "all"}),
                       ("/admin/announcements", {"title": "Giả mạo"}), ("/admin/announcements/1/delete", {})):
        assert client.post(API + path, json=body, headers=h).status_code == 403
    assert client.get(f"{API}/admin/gifts/catalog", headers=h).status_code == 403
    assert news(client, h)["gifts"] == []


def test_each_exp_track_is_edited_alone(client: TestClient) -> None:
    admin = admin_headers(client)
    h, uid = player(client, "cau_thu")
    skills = get_game_data().skills
    url = f"{API}/admin/users/{uid}"
    client.post(f"{url}/exp", json={"delta": skills.exp_to_next(1) + 3, "track": "fishing", "reason": "đền bù"}, headers=admin)
    client.post(f"{url}/level", json={"level": 9, "track": "farming", "reason": "đền bù"}, headers=admin)
    ch = client.get(f"{API}/characters/me", headers=h).json()["character"]
    assert (ch["skills"]["fishing"]["level"], ch["skills"]["fishing"]["exp"]) == (2, 3)
    assert ch["skills"]["farming"]["level"] == 9 and ch["level"] == 1
    tracks = {t["code"]: t["level"] for t in client.get(url, headers=admin).json()["user"]["character"]["tracks"]}
    assert tracks == {"total": 1, "fishing": 2, "farming": 9}
    for bad in ({"level": skills.max_level + 1, "track": "fishing"}, {"level": 2, "track": "bay"}):
        assert client.post(f"{url}/level", json={**bad, "reason": "thử"}, headers=admin).status_code == 422


def test_gift_waits_in_the_box_and_is_claimed_once(client: TestClient) -> None:
    admin = admin_headers(client)
    h, uid = player(client, "nhan_qua")
    other, _ = player(client, "hang_xom")
    catalog = client.get(f"{API}/admin/gifts/catalog", headers=admin).json()["items"]
    wear = next(i["code"] for i in catalog if i["kind"] == "wear")
    chair = next(i["code"] for i in catalog if i["kind"] == "furniture")
    before, had = coins_of(client, h), bag(client, h).get("seed_carrot", 0)
    with client.session_factory() as db:
        cid = db.scalar(select(Character.id).where(Character.user_id == uid))
        stored = house_service.storage_map(db, cid).get(chair, 0)
    body = {"message": "Quà sự kiện", "coins": 300, "items": [
        {"kind": "item", "code": "seed_carrot", "qty": 2}, {"kind": "item", "code": "seed_carrot", "qty": 3},
        {"kind": "furniture", "code": chair, "qty": 2}, {"kind": "wear", "code": wear}]}
    assert client.post(f"{API}/admin/users/{uid}/gift", json=body, headers=admin).status_code == 200
    assert coins_of(client, h) == before  # chưa nhận thì chưa có gì
    gift = news(client, h)["gifts"][0]
    assert gift["coins"] == 300 and gift["items"][0]["qty"] == 5

    claim = f"{API}/news/gifts/{gift['id']}/claim"
    assert client.post(claim, headers=other).status_code == 404
    res = client.post(claim, headers=h).json()
    assert res["character"]["coins"] == before + 300 and res["gifts"] == []
    assert bag(client, h)["seed_carrot"] == had + 5
    again = client.post(claim, headers=h)
    assert again.status_code == 409 and again.json()["error_code"] == "GIFT_CLAIMED"
    assert coins_of(client, h) == before + 300
    with client.session_factory() as db:
        assert house_service.storage_map(db, cid)[chair] == stored + 2
        assert wear in wardrobe_service.owned_codes(db, cid)
        assert [t.delta for t in db.scalars(select(CurrencyTransaction).where(CurrencyTransaction.reason == "admin_gift"))] == [300]
        assert db.scalar(select(AdminAudit).where(AdminAudit.action == "gift")).details["coins"] == 300

    # Quần áo đã có thì vẫn mở được quà, không lỗi
    client.post(f"{API}/admin/users/{uid}/gift", json={"message": "Lần nữa", "items": [{"kind": "wear", "code": wear}]}, headers=admin)
    gid = news(client, h)["gifts"][0]["id"]
    assert "đã có sẵn" in client.post(f"{API}/news/gifts/{gid}/claim", headers=h).json()["message"]


def test_two_claims_at_once_pay_once(client: TestClient) -> None:
    admin = admin_headers(client)
    h, uid = player(client, "bam_nhanh")
    client.post(f"{API}/admin/users/{uid}/gift", json={"message": "Quà xu", "coins": 500}, headers=admin)
    gid = news(client, h)["gifts"][0]["id"]
    before = coins_of(client, h)
    with ThreadPoolExecutor(4) as pool:
        codes = sorted(r.status_code for r in pool.map(lambda _: client.post(f"{API}/news/gifts/{gid}/claim", headers=h), range(4)))
    assert codes == [200, 409, 409, 409] and coins_of(client, h) == before + 500


def test_full_bag_keeps_the_rest_for_later(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    admin = admin_headers(client)
    h, uid = player(client, "tui_day")
    had = bag(client, h).get("seed_carrot", 0)
    client.post(f"{API}/admin/users/{uid}/gift", json={"message": "Nhiều hạt", "coins": 10,
                "items": [{"kind": "item", "code": "seed_carrot", "qty": 9}]}, headers=admin)
    gid = news(client, h)["gifts"][0]["id"]
    room = {"n": 4}
    real = inventory_service.bag_room
    monkeypatch.setattr(inventory_service, "bag_room", lambda *a: min(room["n"], real(*a)))
    res = client.post(f"{API}/news/gifts/{gid}/claim", headers=h).json()
    assert res["gifts"][0]["items"][0]["qty"] == 5 and res["gifts"][0]["coins"] == 0
    room["n"] = 0
    full = client.post(f"{API}/news/gifts/{gid}/claim", headers=h)
    assert full.status_code == 409 and full.json()["error_code"] == "BAG_FULL"
    room["n"] = 99
    assert client.post(f"{API}/news/gifts/{gid}/claim", headers=h).json()["gifts"] == []
    assert bag(client, h)["seed_carrot"] == had + 9


def test_gift_for_everyone_skips_banned(client: TestClient) -> None:
    admin = admin_headers(client)
    a, _ = player(client, "nguoi_mot")
    _, banned = player(client, "nguoi_hai")
    client.post(f"{API}/admin/users/{banned}/ban", json={"banned": True}, headers=admin)
    body = {"message": "Chúc mừng năm mới", "coins": 50}
    assert client.post(f"{API}/admin/gifts", json={**body, "target": "all"}, headers=admin).json()["sent"] == 1
    assert len(news(client, a)["gifts"]) == 1
    assert client.post(f"{API}/admin/gifts", json={**body, "target": "online"}, headers=admin).status_code == 409
    with client.session_factory() as db:
        assert len(db.scalars(select(Gift)).all()) == 1


def test_bad_gifts_are_refused(client: TestClient) -> None:
    admin = admin_headers(client)
    _, uid = player(client, "qua_hong")
    for body in ({"message": "Rỗng"}, {"message": "Âm xu", "coins": -5}, {"message": "Quá tay", "coins": 1_000_001},
                 {"message": "Món lạ", "items": [{"kind": "item", "code": "khong_co"}]},
                 {"message": "Số 0", "items": [{"kind": "item", "code": "seed_carrot", "qty": 0}]}):
        assert client.post(f"{API}/admin/users/{uid}/gift", json=body, headers=admin).status_code == 422, body


def test_announcements_show_expire_and_can_be_removed(client: TestClient, clock: FakeClock) -> None:
    admin = admin_headers(client)
    h, _ = player(client, "doc_tin")
    url = f"{API}/admin/announcements"
    nowhere = client.post(url, json={"title": "Không nơi nào", "on_board": False, "in_chat": False}, headers=admin)
    assert nowhere.status_code == 422 and "ít nhất một nơi" in nowhere.json()["message"]
    assert client.post(url, json={"title": "   "}, headers=admin).status_code == 422
    client.post(url, json={"title": "Bảo trì tối nay", "days": 1}, headers=admin)
    keep = client.post(url, json={"kind": "event", "title": "Lễ hội câu cá", "body": "Bắt đầu 19 giờ", "days": None},
                       headers=admin).json()["announcement"]
    rows = news(client, h)["announcements"]
    assert [r["title"] for r in rows] == ["Lễ hội câu cá", "Bảo trì tối nay"]
    assert rows[0]["kind_name"] == "Sự kiện" and rows[0]["expires_at"] is None
    clock.advance(86_401)
    assert [r["id"] for r in news(client, h)["announcements"]] == [keep["id"]]
    assert client.post(f"{url}/{keep['id']}/delete", headers=admin).status_code == 200
    assert client.post(f"{url}/{keep['id']}/delete", headers=admin).status_code == 404
    assert news(client, h)["announcements"] == []


def test_online_player_hears_at_once(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(hub, "session_factory", client.session_factory)
    admin = admin_headers(client)
    h, uid = player(client, "dang_choi")
    with client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "auth", "token": h["Authorization"].split()[1]})

        def wait(kind: str) -> dict:
            for _ in range(30):
                if (m := ws.receive_json())["type"] == kind:
                    return m
            raise AssertionError(kind)

        wait("welcome")
        client.post(f"{API}/admin/announcements", json={"title": "Mưa vàng"}, headers=admin)
        assert wait("announce")["announcement"]["title"] == "Mưa vàng"
        client.post(f"{API}/admin/users/{uid}/gift", json={"message": "Quà xu", "coins": 5}, headers=admin)
        wait("gift")
        client.post(f"{API}/admin/users/{uid}/coins", json={"delta": 7, "reason": "đền bù"}, headers=admin)
        wait("profile")
