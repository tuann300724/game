"""Test ghé quán ở Sảnh chính: mọi dịch vụ chạy được, trừ xu đúng, kiểm tra vị trí, không cày được xu/EXP."""
from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.models import Character, CurrencyTransaction
from app.services.character_service import _BUILDING_SERVICES, _LUCKY_PRIZES
from app.services.game_data import get_game_data
from tests.conftest import FakeClock, place
from tests.test_islands import make_player


def _visit(client: TestClient, headers: dict[str, str], cid: int, building: str, action: str, at: str | None = None):
    map_id, (x, y) = next((m.map_id, d) for m in get_game_data().maps.values() if (d := m.building_door(at or building)))
    place(client, cid, map_id, x, y + 10)
    return client.post("/api/v1/characters/me/visit-building", headers=headers,
                       json={"building_name": building, "action_id": action, "x": x, "y": y + 10})


def test_every_service_works(client: TestClient, clock: FakeClock) -> None:
    h, cid, _ = make_player(client, "khach_quen")
    with client.session_factory() as s:
        s.get(Character, cid).coins = 5000
        s.commit()
    for (building, action), spec in _BUILDING_SERVICES.items():
        clock.advance(61)
        before = client.get("/api/v1/characters/me", headers=h).json()["character"]["coins"]
        r = _visit(client, h, cid, building, action)
        assert r.status_code == 200, (building, action, r.text)
        if action != "lucky_spin":
            assert r.json()["character"]["coins"] == before - spec["cost"]
    with client.session_factory() as s:  # tiền ra vào đều có trong sổ cái
        reasons = set(s.scalars(select(CurrencyTransaction.reason).where(CurrencyTransaction.character_id == cid)))
        assert {"building_service", "lucky_spin"} <= reasons


def test_service_limits(client: TestClient, clock: FakeClock) -> None:
    h, cid, _ = make_player(client, "khach_nghich")
    clock.advance(1)
    assert _visit(client, h, cid, "Quán Kem", "vanilla_cone", at="Tiệm Sách").json()["error_code"] == "TOO_FAR"
    clock.advance(1)
    assert _visit(client, h, cid, "Quán Kem", "ramen").json()["error_code"] == "UNKNOWN_ACTION"
    # Hết xu: không trừ, không hồi
    with client.session_factory() as s:
        s.get(Character, cid).coins = 5
        s.commit()
    clock.advance(1)
    assert _visit(client, h, cid, "Quán Kem", "vanilla_cone").json()["error_code"] == "NOT_ENOUGH_COINS"
    # Dịch vụ miễn phí phải chờ giữa hai lần
    clock.advance(1)
    assert _visit(client, h, cid, "Tiệm Thú Cưng", "pet_cat").status_code == 200
    clock.advance(5)
    assert _visit(client, h, cid, "Tiệm Thú Cưng", "pet_cat").json()["error_code"] == "SERVICE_RESTING"
    # Hộp quà trung bình phải trả ít hơn giá vé
    average = sum(p * w for p, w in _LUCKY_PRIZES) / sum(w for _, w in _LUCKY_PRIZES)
    assert average < _BUILDING_SERVICES[("Tiệm Đồ Chơi", "lucky_spin")]["cost"]
