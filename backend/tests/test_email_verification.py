"""Xác minh email: đăng ký, đăng nhập máy lạ, tài khoản cũ, chống dò mã, gửi lại, SMTP."""
from __future__ import annotations

import re
import smtplib

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.config import Settings, get_settings
from app.models import EmailChallenge, TrustedDevice, User
from app.services import admin_service, mailer
from app.services.errors import GameError
from tests.conftest import FakeClock

AUTH = "/api/v1/auth"
MAIL = "be.meo@example.com"


@pytest.fixture()
def box(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> list[dict]:
    """Bật xác minh và hứng mọi email gửi đi."""
    sent: list[dict] = []
    monkeypatch.setattr(get_settings(), "email_verification", True)
    monkeypatch.setattr(mailer, "send", lambda to, subject, text, html: sent.append({"to": to, "subject": subject, "text": text}))
    return sent


def code_of(mail: dict) -> str:
    return re.search(r"\b\d{6}\b", mail["text"]).group()


def post(client: TestClient, path: str, **body):
    return client.post(f"{AUTH}{path}", json=body)


def register(client: TestClient, box: list[dict], name: str = "be_meo", email: str = MAIL) -> dict:
    ch = post(client, "/register", username=name, password="matkhau123", email=email).json()["challenge"]
    res = post(client, "/verify", challenge=ch["id"], code=code_of(box[-1]))
    assert res.status_code == 200, res.text
    return res.json()


def count(client: TestClient, model) -> int:
    with client.session_factory() as db:
        return db.scalar(select(func.count()).select_from(model))


def test_register_needs_the_code(client: TestClient, box: list[dict]) -> None:
    assert client.get(f"{AUTH}/config").json()["email_verification"] is True
    assert post(client, "/register", username="be_meo", password="matkhau123").json()["error_code"] == "EMAIL_REQUIRED"
    bad = post(client, "/register", username="be_meo", password="matkhau123", email="khong-phai-email")
    assert bad.status_code == 422 and "Email chưa đúng" in bad.json()["message"]
    res = post(client, "/register", username="be_meo", password="matkhau123", email=" Be.Meo@Example.com ").json()
    assert "access_token" not in res and res["challenge"]["email_hint"] == "be•••@example.com"
    assert box[0]["to"] == MAIL and count(client, User) == 0  # chưa nhập mã thì chưa có tài khoản
    code = code_of(box[0])
    assert code not in str(res)
    with client.session_factory() as db:
        row = db.scalars(select(EmailChallenge)).one()
        assert row.code_hash != code and "matkhau123" not in row.password_hash
    ok = post(client, "/verify", challenge=res["challenge"]["id"], code=code).json()
    assert ok["access_token"] and ok["device_token"] and ok["user"]["username"] == "be_meo"
    # Mỗi mã chỉ dùng một lần
    assert post(client, "/verify", challenge=res["challenge"]["id"], code=code).json()["error_code"] == "CODE_EXPIRED"


def test_login_asks_on_new_device_only(client: TestClient, box: list[dict], clock: FakeClock) -> None:
    device = register(client, box)["device_token"]
    creds = {"username": "be_meo", "password": "matkhau123"}
    assert "access_token" in post(client, "/login", **creds, device_token=device).json() and len(box) == 1
    assert post(client, "/login", username="be_meo", password="sai-roi-nhe", device_token=device).status_code == 401  # máy quen vẫn cần mật khẩu
    for token in (None, "khoa-bia-dat"):
        res = post(client, "/login", **creds, device_token=token).json()
        assert "access_token" not in res and res["challenge"]["purpose"] == "login"
    assert "access_token" in post(client, "/verify", challenge=res["challenge"]["id"], code=code_of(box[-1])).json()
    clock.advance(31 * 86400)
    assert "challenge" in post(client, "/login", **creds, device_token=device).json()  # quá 30 ngày thì hỏi lại


def test_device_of_another_account_does_not_count(client: TestClient, box: list[dict]) -> None:
    mine = register(client, box)["device_token"]
    register(client, box, "ban_khac", "khac@example.com")
    assert "challenge" in post(client, "/login", username="ban_khac", password="matkhau123", device_token=mine).json()


def test_always_ask_when_devices_are_not_remembered(client: TestClient, box: list[dict], monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "trusted_device_days", 0)
    assert register(client, box)["device_token"] is None
    assert "challenge" in post(client, "/login", username="be_meo", password="matkhau123").json()


def test_old_account_links_email(client: TestClient, box: list[dict], monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "email_verification", False)
    assert "access_token" in post(client, "/register", username="nguoi_cu", password="matkhau123").json()
    monkeypatch.setattr(get_settings(), "email_verification", True)
    ch = post(client, "/login", username="nguoi_cu", password="matkhau123").json()["challenge"]
    assert ch["needs_email"] and ch["email_hint"] is None and box == []
    assert post(client, "/verify", challenge=ch["id"], code="000000").json()["error_code"] == "CODE_WRONG"
    assert post(client, "/verify/resend", challenge=ch["id"]).json()["error_code"] == "EMAIL_REQUIRED"
    assert not post(client, "/verify/email", challenge=ch["id"], email=MAIL).json()["challenge"]["needs_email"]
    assert post(client, "/verify/email", challenge=ch["id"], email="khac@example.com").json()["error_code"] == "CODE_SENT"
    assert "access_token" in post(client, "/verify", challenge=ch["id"], code=code_of(box[-1])).json()
    with client.session_factory() as db:
        assert db.scalar(select(User.email)) == MAIL


def test_wrong_codes_are_limited(client: TestClient, box: list[dict], clock: FakeClock) -> None:
    ch = post(client, "/register", username="be_meo", password="matkhau123", email=MAIL).json()["challenge"]["id"]
    right = code_of(box[0])
    wrong = f"{(int(right) + 1) % 10**6:06d}"
    assert [post(client, "/verify", challenge=ch, code=wrong).json()["details"]["left"] for _ in range(5)] == [4, 3, 2, 1, 0]
    assert post(client, "/verify", challenge=ch, code=right).json()["error_code"] == "CODE_LOCKED"
    assert post(client, "/verify/resend", challenge=ch).json()["error_code"] == "RATE_LIMITED"
    clock.advance(61)
    assert post(client, "/verify/resend", challenge=ch).status_code == 200 and len(box) == 2
    if code_of(box[1]) != right:
        assert post(client, "/verify", challenge=ch, code=right).json()["error_code"] == "CODE_WRONG"  # mã cũ hết hiệu lực
    assert "access_token" in post(client, "/verify", challenge=ch, code=code_of(box[1])).json()


def test_code_expires_and_is_cleaned_up(client: TestClient, box: list[dict], clock: FakeClock) -> None:
    ch = post(client, "/register", username="be_meo", password="matkhau123", email=MAIL).json()["challenge"]["id"]
    clock.advance(601)
    assert post(client, "/verify", challenge=ch, code=code_of(box[0])).json()["error_code"] == "CODE_EXPIRED"
    post(client, "/register", username="ban_moi", password="matkhau123", email="moi@example.com")
    assert count(client, EmailChallenge) == 1 and count(client, User) == 0


def test_used_email_is_not_revealed(client: TestClient, box: list[dict]) -> None:
    register(client, box)
    res = post(client, "/register", username="ke_la", password="matkhau123", email=MAIL)
    notice = box[-1]
    fresh = post(client, "/register", username="ke_la", password="matkhau123", email="be.moi@example.com")
    assert res.status_code == fresh.status_code
    assert {**res.json()["challenge"], "id": ""} == {**fresh.json()["challenge"], "id": ""}  # màn hình không lộ email đã có chủ
    assert "be_meo" in notice["text"] and not re.search(r"\b\d{6}\b", notice["text"])
    assert post(client, "/verify", challenge=res.json()["challenge"]["id"], code="123456").json()["error_code"] == "CODE_WRONG"


def test_one_address_cannot_be_flooded(client: TestClient, box: list[dict], clock: FakeClock) -> None:
    for i in range(10):
        clock.advance(10)
        last = post(client, "/register", username=f"spam_{i}", password="matkhau123", email=MAIL)
    assert last.json()["error_code"] == "RATE_LIMITED" and len(box) <= 7


def test_name_taken_while_waiting(client: TestClient, box: list[dict]) -> None:
    ch = post(client, "/register", username="be_meo", password="matkhau123", email="cham@example.com").json()["challenge"]["id"]
    slow = code_of(box[0])
    register(client, box)
    assert post(client, "/verify", challenge=ch, code=slow).json()["error_code"] == "USERNAME_TAKEN"


def test_password_reset_forgets_devices(client: TestClient, box: list[dict]) -> None:
    device = register(client, box)["device_token"]
    with client.session_factory() as db:
        user = db.scalars(select(User)).one()
        admin_service.reset_password(db, user, user.id, "matkhaumoi1")
    assert count(client, TrustedDevice) == 0
    assert "challenge" in post(client, "/login", username="be_meo", password="matkhaumoi1", device_token=device).json()


def test_failed_mail_leaves_no_account(client: TestClient, box: list[dict], monkeypatch: pytest.MonkeyPatch) -> None:
    def broken(*_a) -> None:
        raise GameError("MAIL_FAILED", "x", 503)

    with monkeypatch.context() as m:
        m.setattr(mailer, "send", broken)
        assert post(client, "/register", username="be_meo", password="matkhau123", email=MAIL).status_code == 503
    assert count(client, User) == 0 and register(client, box)["access_token"]


def test_smtp_uses_tls_and_hides_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    log: list = []

    class Server:
        def __init__(self, host: str, port: int, **_kw) -> None:
            log.append((host, port))

        def __enter__(self):
            return self

        def __exit__(self, *_a) -> None:
            return None

        def starttls(self, context) -> None:
            log.append("tls")

        def login(self, _user: str, password: str) -> None:
            log.append("login")
            if password != "dung":
                raise smtplib.SMTPAuthenticationError(535, b"no")

        def send_message(self, msg) -> None:
            log.append((msg["To"], str(msg["Subject"])))

    cfg = get_settings()
    for key, value in {"smtp_host": "smtp.example.com", "smtp_username": "a@example.com", "smtp_password": "dung"}.items():
        monkeypatch.setattr(cfg, key, value)
    monkeypatch.setattr(smtplib, "SMTP", Server)
    mailer.send_code(MAIL, "012345", "be_meo", 10, "login")
    assert log == [("smtp.example.com", 587), "tls", "login", (MAIL, "012345 là mã xác minh Đảo Kẹo Bông")]
    monkeypatch.setattr(cfg, "smtp_password", "sai")
    with pytest.raises(GameError) as err:
        mailer.send_code(MAIL, "012345", "be_meo", 10, "login")
    assert err.value.error_code == "MAIL_FAILED"


def test_default_is_on_for_production_only() -> None:
    plain = {"_env_file": None, "email_verification": None}
    assert not Settings(**plain, environment="development", smtp_host="").verify_email
    assert Settings(**plain, environment="development", smtp_host="smtp.example.com").verify_email
    assert Settings(**plain, environment="production", smtp_host="").verify_email
