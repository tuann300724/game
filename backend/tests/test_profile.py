"""Test trang cá nhân: xem trang mình, trang người khác, chỉnh sửa, quyền riêng tư."""
from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.models import Achievement, CharacterProfile, CollectionEntry, QuestProgress, User
from app.services.game_data import get_game_data
from app.websocket.hub import hub
from tests.conftest import FakeClock
from tests.test_islands import API, make_player


def _keys(value: Any) -> set[str]:
    """Mọi khóa xuất hiện trong JSON, kể cả lồng nhau."""
    if isinstance(value, dict):
        return set(value) | {k for v in value.values() for k in _keys(v)}
    if isinstance(value, list):
        return {k for v in value for k in _keys(v)}
    return set()


def _form(**changes: Any) -> dict[str, Any]:
    cfg = get_game_data().profile
    return {"status": "", "bio": "", "theme": cfg.default_theme, "pattern": cfg.default_pattern,
            "showcase": [], "hidden": [], **changes}


def _seed_progress(client: TestClient, character_id: int) -> None:
    with client.session_factory() as s:
        s.add_all([
            QuestProgress(character_id=character_id, stat_key="fish_caught", value=7),
            QuestProgress(character_id=character_id, stat_key="coins_earned", value=99999),
            Achievement(character_id=character_id, achievement_id="can_thu_tap_su"),
            CollectionEntry(character_id=character_id, fish_id=get_game_data().fish.fish[0].id, count=7, best_size=12.5),
        ])
        s.commit()


def test_default_profile_uses_real_data(client: TestClient) -> None:
    h, cid, _ = make_player(client, "an_nhien")
    _seed_progress(client, cid)
    cfg = get_game_data().profile
    p = client.get(f"{API}/profiles/me", headers=h).json()["profile"]
    assert (p["status"], p["bio"], p["theme"], p["pattern"]) == ("", "", cfg.default_theme, cfg.default_pattern)
    assert p["relation"]["state"] == "self" and p["online"] is False
    assert p["stats"]["fish_caught"] == 7 and p["stats"]["fish_species"] == 1 and p["stats"]["crop_harvested"] == 0
    assert p["stats"]["house"]["name"] and p["stats"]["pond_capacity"] == get_game_data().pond.capacity(1)
    assert set(p["skills"]) == set(get_game_data().skills.skills)
    # "Có nhà có cửa" mở sẵn vì ai cũng được tặng nhà lúc tạo nhân vật
    assert [a["id"] for a in p["achievements"]["unlocked"]] == ["can_thu_tap_su", "co_nha_co_cua"]
    assert [i["code"] for i in p["showcase_options"]] == [
        "ach:can_thu_tap_su", "ach:co_nha_co_cua", f"fish:{get_game_data().fish.fish[0].id}"]
    # Chỉ mở xem thì không ghi gì vào database
    with client.session_factory() as s:
        assert s.get(CharacterProfile, cid) is None


def test_edit_then_others_see_it(client: TestClient) -> None:
    a, a_id, _ = make_player(client, "chu_trang")
    b, _, _ = make_player(client, "khach_xem")
    _seed_progress(client, a_id)
    fish = f"fish:{get_game_data().fish.fish[0].id}"
    r = client.put(f"{API}/profiles/me", headers=a, json=_form(
        status="  Đang   câu cá 🎣 ", bio="Thích mưa\nvà kẹo bông", theme="mint", pattern="star", showcase=[fish, "ach:can_thu_tap_su"]))
    assert r.status_code == 200, r.text
    seen = client.get(f"{API}/profiles/{a_id}", headers=b).json()["profile"]
    assert (seen["status"], seen["bio"]) == ("Đang câu cá 🎣", "Thích mưa và kẹo bông")
    assert (seen["theme"], seen["pattern"]) == ("mint", "star")
    assert [i["code"] for i in seen["showcase"]] == [fish, "ach:can_thu_tap_su"]
    assert "kỷ lục 12.5 cm" in seen["showcase"][0]["note"]
    assert seen["relation"]["state"] == "none"


def test_public_view_never_leaks_private_fields(client: TestClient) -> None:
    a, a_id, _ = make_player(client, "kin_dao")
    b, _, _ = make_player(client, "to_mo")
    _seed_progress(client, a_id)
    res = client.get(f"{API}/profiles/{a_id}", headers=b)
    leaked = _keys(res.json()) & {"coins", "coins_earned", "username", "user_id", "vitals", "energy", "x", "y", "map_id",
                                  "showcase_options", "gear"}
    assert not leaked
    assert "kin_dao" not in res.text and "99999" not in res.text
    assert "exp" not in res.json()["profile"]


def test_hidden_sections(client: TestClient) -> None:
    a, a_id, _ = make_player(client, "it_noi")
    b, _, _ = make_player(client, "hang_xom")
    _seed_progress(client, a_id)
    client.put(f"{API}/profiles/me", headers=a, json=_form(hidden=["stats", "achievements"]))
    seen = client.get(f"{API}/profiles/{a_id}", headers=b).json()["profile"]
    assert seen["stats"] is None and seen["achievements"] is None and seen["skills"] is not None
    assert seen["hidden"] == ["achievements", "stats"]
    # Chủ trang vẫn thấy đủ; xem theo id của mình thì thấy đúng như người khác
    assert client.get(f"{API}/profiles/me", headers=a).json()["profile"]["stats"]["fish_caught"] == 7
    preview = client.get(f"{API}/profiles/{a_id}", headers=a).json()["profile"]
    assert preview["stats"] is None and preview["relation"]["state"] == "self"


@pytest.mark.parametrize(("changes", "status", "code"), [
    ({"bio": "x" * 141}, 422, "TEXT_TOO_LONG"),
    ({"status": "y" * 41}, 422, "TEXT_TOO_LONG"),
    ({"bio": "đồ óc chó"}, 422, "BAD_TEXT"),
    ({"status": "VCL!"}, 422, "BAD_TEXT"),
    ({"theme": "neon"}, 422, "INVALID_STYLE"),
    ({"pattern": "url(x)"}, 422, "INVALID_STYLE"),
    ({"showcase": ["ach:truyen_thuyet"]}, 422, "SHOWCASE_LOCKED"),
    ({"showcase": ["coins"]}, 422, "SHOWCASE_LOCKED"),
    ({"showcase": ["a", "b", "c", "d", "e"]}, 422, "SHOWCASE_FULL"),
    ({"hidden": ["name"]}, 422, "VALIDATION_ERROR"),
    ({"bio": "z" * 5000}, 422, "VALIDATION_ERROR"),
])
def test_bad_edits_are_rejected(client: TestClient, changes: dict[str, Any], status: int, code: str) -> None:
    h, cid, _ = make_player(client, "nghich_ngom")
    r = client.put(f"{API}/profiles/me", headers=h, json=_form(**changes))
    assert (r.status_code, r.json()["error_code"]) == (status, code), r.text
    with client.session_factory() as s:
        assert s.get(CharacterProfile, cid) is None


def test_text_at_limit_and_trimmed_spaces_are_ok(client: TestClient) -> None:
    h, _, _ = make_player(client, "vua_du")
    r = client.put(f"{API}/profiles/me", headers=h, json=_form(bio="ặ" * 140 + "   "))
    assert r.status_code == 200 and r.json()["profile"]["bio"] == "ặ" * 140


def test_relation_follows_friend_requests(client: TestClient) -> None:
    a, a_id, _ = make_player(client, "ban_a")
    b, b_id, _ = make_player(client, "ban_b")
    state = lambda h, cid: client.get(f"{API}/profiles/{cid}", headers=h).json()["profile"]["relation"]  # noqa: E731
    client.post(f"{API}/friends/requests", headers=a, json={"name": "ban b"})
    assert state(a, b_id)["state"] == "outgoing"
    incoming = state(b, a_id)
    assert incoming["state"] == "incoming"
    assert client.post(f"{API}/friends/requests/{incoming['request_id']}/accept", headers=b).status_code == 200
    assert state(a, b_id)["state"] == state(b, a_id)["state"] == "friend"
    assert client.get(f"{API}/profiles/me", headers=a).json()["profile"]["stats"]["friends"] == 1


def test_unknown_banned_and_anonymous(client: TestClient) -> None:
    a, a_id, _ = make_player(client, "bi_khoa")
    b, _, _ = make_player(client, "nguoi_tot")
    assert client.get(f"{API}/profiles/999999", headers=b).status_code == 404
    assert client.get(f"{API}/profiles/{a_id}").status_code == 401
    with client.session_factory() as s:
        s.query(User).filter_by(username="bi_khoa").one().is_active = False
        s.commit()
    assert client.get(f"{API}/profiles/{a_id}", headers=b).status_code == 404


def test_edit_is_rate_limited(client: TestClient, clock: FakeClock) -> None:
    h, _, _ = make_player(client, "bam_lien_tuc")
    rule = get_game_data().actions.rate_limits["profile_edit"]
    codes = [client.put(f"{API}/profiles/me", headers=h, json=_form(bio=str(i))).status_code for i in range(rule.capacity + 1)]
    assert codes == [200] * rule.capacity + [429]
    clock.advance(1 / rule.refill_per_second + 1)
    assert client.put(f"{API}/profiles/me", headers=h, json=_form()).status_code == 200


def test_online_comes_from_realtime(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(hub, "session_factory", client.session_factory)
    _, a_id, token = make_player(client, "dang_choi")
    b, _, _ = make_player(client, "nguoi_ngoai")
    with client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "auth", "token": token})
        assert ws.receive_json()["type"] == "welcome"
        seen = client.get(f"{API}/profiles/{a_id}", headers=b).json()["profile"]
        assert seen["online"] is True and seen["zone"] == "Đảo nhà"
