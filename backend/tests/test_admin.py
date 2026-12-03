"""Test trang quản trị: phân quyền, khóa tài khoản, chỉnh xu có sổ cái, chống tự hại, xóa có xác nhận."""
from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.models import AdminAudit, CurrencyTransaction, User
from app.services.admin_service import ensure_admin
from app.services.game_data import get_game_data
from tests.conftest import FakeClock

API = "/api/v1"


def register(client: TestClient, name: str, password: str = "matkhau123") -> str:
    res = client.post(f"{API}/auth/register", json={"username": name, "password": password})
    assert res.status_code == 201, res.text
    return res.json()["access_token"]


def make_character(client: TestClient, token: str, name: str) -> None:
    cfg = get_game_data().character
    res = client.post(f"{API}/characters", headers={"Authorization": f"Bearer {token}"},
                      json={"name": name, "hair_color": cfg.hair_colors[0].hex, "shirt_color": cfg.shirt_colors[0].hex})
    assert res.status_code in (200, 201), res.text


def admin_headers(client: TestClient) -> dict[str, str]:
    with client.session_factory() as db:
        ensure_admin(db, "quan_tri", "matkhau-admin")
    res = client.post(f"{API}/auth/login", json={"username": "quan_tri", "password": "matkhau-admin"})
    assert res.status_code == 200 and res.json()["user"]["is_admin"] is True
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def user_id(client: TestClient, name: str) -> int:
    with client.session_factory() as db:
        return db.scalar(select(User.id).where(User.username == name))


def test_non_admin_is_forbidden(client: TestClient) -> None:
    token = register(client, "nguoi_thuong")
    h = {"Authorization": f"Bearer {token}"}
    assert client.get(f"{API}/auth/me", headers=h).json()["is_admin"] is False
    for path in ("/admin/stats", "/admin/users", "/admin/audit"):
        res = client.get(API + path, headers=h)
        assert res.status_code == 403 and res.json()["error_code"] == "FORBIDDEN"
    assert client.get(f"{API}/admin/users").status_code == 401


def test_list_search_and_stats(client: TestClient) -> None:
    h = admin_headers(client)
    for name in ("ca_chep", "ca_ro", "bap_cai"):
        register(client, name)
    res = client.get(f"{API}/admin/users", params={"q": "ca_", "size": 1}, headers=h).json()
    assert res["total"] == 2 and len(res["users"]) == 1
    assert client.get(f"{API}/admin/users", params={"status": "admin"}, headers=h).json()["total"] == 1
    stats = client.get(f"{API}/admin/stats", headers=h).json()["stats"]
    assert stats["users"] == 4 and stats["admins"] == 1


def test_ban_revokes_and_blocks_login(client: TestClient) -> None:
    h = admin_headers(client)
    token = register(client, "bi_khoa")
    uid = user_id(client, "bi_khoa")
    res = client.post(f"{API}/admin/users/{uid}/ban", json={"banned": True, "reason": "spam chat"}, headers=h)
    assert res.status_code == 200 and res.json()["user"]["is_active"] is False
    assert client.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401
    login = client.post(f"{API}/auth/login", json={"username": "bi_khoa", "password": "matkhau123"})
    assert login.json()["error_code"] == "ACCOUNT_DISABLED"

    client.post(f"{API}/admin/users/{uid}/ban", json={"banned": False}, headers=h)
    login = client.post(f"{API}/auth/login", json={"username": "bi_khoa", "password": "matkhau123"})
    assert login.status_code == 200
    actions = [e["action"] for e in client.get(f"{API}/admin/audit", headers=h).json()["entries"]]
    assert actions[:2] == ["unban", "ban"]


def test_coin_adjust_uses_ledger_and_audit(client: TestClient) -> None:
    h = admin_headers(client)
    token = register(client, "duoc_thuong")
    make_character(client, token, "Duoc Thuong")
    uid = user_id(client, "duoc_thuong")
    before = client.get(f"{API}/admin/users/{uid}", headers=h).json()["user"]["character"]["coins"]

    res = client.post(f"{API}/admin/users/{uid}/coins", json={"delta": 500, "reason": "đền bù lỗi"}, headers=h)
    assert res.json()["user"]["character"]["coins"] == before + 500
    too_much = client.post(f"{API}/admin/users/{uid}/coins", json={"delta": -(before + 10_000), "reason": "thu hồi"}, headers=h)
    assert too_much.status_code == 409  # không bao giờ âm xu
    assert client.post(f"{API}/admin/users/{uid}/coins", json={"delta": 0, "reason": "abc"}, headers=h).status_code == 422

    with client.session_factory() as db:
        tx = db.scalars(select(CurrencyTransaction).where(CurrencyTransaction.reason == "admin_adjust")).all()
        assert [t.delta for t in tx] == [500]
        audit = db.scalars(select(AdminAudit).where(AdminAudit.action == "adjust_coins")).all()
        assert len(audit) == 1 and audit[0].details["reason"] == "đền bù lỗi"


def test_admin_cannot_harm_self_and_password_reset(client: TestClient) -> None:
    h = admin_headers(client)
    me = user_id(client, "quan_tri")
    for path, body in ((f"/admin/users/{me}/ban", {"banned": True}),
                       (f"/admin/users/{me}/admin", {"is_admin": False}),
                       (f"/admin/users/{me}/delete", {"confirm_username": "quan_tri"})):
        res = client.post(API + path, json=body, headers=h)
        assert res.status_code == 409 and res.json()["error_code"] == "CANNOT_TARGET_SELF"

    token = register(client, "quen_mk")
    uid = user_id(client, "quen_mk")
    assert client.post(f"{API}/admin/users/{uid}/password", json={"new_password": "ngan"}, headers=h).status_code == 422
    assert client.post(f"{API}/admin/users/{uid}/password", json={"new_password": "matkhaumoi1"}, headers=h).status_code == 200
    assert client.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401
    assert client.post(f"{API}/auth/login", json={"username": "quen_mk", "password": "matkhaumoi1"}).status_code == 200
    with client.session_factory() as db:
        entry = db.scalar(select(AdminAudit).where(AdminAudit.action == "reset_password"))
        assert "matkhaumoi1" not in str(entry.details)

    # Cấp quyền admin cho người khác rồi họ vào được trang quản trị
    client.post(f"{API}/admin/users/{uid}/admin", json={"is_admin": True}, headers=h)
    token2 = client.post(f"{API}/auth/login", json={"username": "quen_mk", "password": "matkhaumoi1"}).json()["access_token"]
    assert client.get(f"{API}/admin/stats", headers={"Authorization": f"Bearer {token2}"}).status_code == 200


def test_delete_requires_confirmation(client: TestClient, clock: FakeClock) -> None:
    h = admin_headers(client)
    token = register(client, "xoa_toi")
    make_character(client, token, "Xoa Toi")
    uid = user_id(client, "xoa_toi")
    wrong = client.post(f"{API}/admin/users/{uid}/delete", json={"confirm_username": "nham"}, headers=h)
    assert wrong.status_code == 422 and wrong.json()["error_code"] == "CONFIRM_MISMATCH"
    ok = client.post(f"{API}/admin/users/{uid}/delete", json={"confirm_username": "XOA_TOI"}, headers=h)
    assert ok.status_code == 200 and ok.json()["had_character"] is True
    assert client.get(f"{API}/admin/users/{uid}", headers=h).status_code == 404
    clock.advance(5)
    # Tên tài khoản và tên nhân vật được giải phóng
    token = register(client, "xoa_toi")
    make_character(client, token, "Xoa Toi")
    with client.session_factory() as db:  # nhật ký vẫn còn dù tài khoản đã xóa
        assert db.scalar(select(AdminAudit).where(AdminAudit.action == "delete_user")).target_username == "xoa_toi"


def test_ensure_admin_bootstrap(client: TestClient) -> None:
    register(client, "san_co")
    with client.session_factory() as db:
        user, created = ensure_admin(db, "san_co", "")  # có sẵn: chỉ cấp quyền, không đổi mật khẩu
        assert created is False and user.is_admin is True
        _, created = ensure_admin(db, "Admin_Moi", "matkhau-admin")
        assert created is True
    assert client.post(f"{API}/auth/login", json={"username": "san_co", "password": "matkhau123"}).status_code == 200
    assert client.post(f"{API}/auth/login", json={"username": "admin_moi", "password": "matkhau-admin"}).json()["user"]["is_admin"]


def test_exp_and_level_adjust(client: TestClient) -> None:
    h = admin_headers(client)
    token = register(client, "len_cap")
    make_character(client, token, "Len Cap")
    uid = user_id(client, "len_cap")
    curve = get_game_data().leveling
    need = curve.exp_to_next(1)
    # Cộng đủ EXP để lên cấp 2 + dư 5
    r = client.post(f"{API}/admin/users/{uid}/exp", json={"delta": need + 5, "reason": "sự kiện"}, headers=h)
    ch = r.json()["user"]["character"]
    assert (ch["level"], ch["exp"]) == (2, 5)
    # Trừ EXP không làm tụt cấp, không âm
    ch = client.post(f"{API}/admin/users/{uid}/exp", json={"delta": -999, "reason": "nhầm"}, headers=h).json()["user"]["character"]
    assert (ch["level"], ch["exp"]) == (2, 0)
    # Đặt thẳng cấp; vượt cấp tối đa bị chặn
    ch = client.post(f"{API}/admin/users/{uid}/level", json={"level": 7, "reason": "đền bù"}, headers=h).json()["user"]["character"]
    assert ch["level"] == 7
    bad = client.post(f"{API}/admin/users/{uid}/level", json={"level": curve.max_level + 1, "reason": "quá"}, headers=h)
    assert bad.status_code == 422
    with client.session_factory() as db:
        actions = [a.action for a in db.scalars(select(AdminAudit).order_by(AdminAudit.id))]
        assert actions.count("adjust_exp") == 2 and actions.count("set_level") == 1
