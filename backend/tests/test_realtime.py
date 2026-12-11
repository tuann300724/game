"""Test giai đoạn 5: reset nhiệm vụ theo ngày, mở khóa thành tựu, kiểm tra tốc độ di chuyển (thuần + WebSocket), lọc chat."""
from __future__ import annotations

import json
import math
from datetime import date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.models import Achievement, Character, Quest, QuestProgress
from app.services import progress_service
from app.services.chat_filter import filter_text
from app.services.game_data import get_game_data
from app.services.movement import allowed_distance, check_step
from app.services.progress_service import day_key, next_reset, pick_daily, record, record_max
from app.websocket.hub import hub
from tests.conftest import FakeClock, place


def make_player(client: TestClient, name: str) -> tuple[dict[str, str], int, str]:
    res = client.post("/api/v1/auth/register", json={"username": name, "password": "matkhau123"})
    token = res.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    cfg = get_game_data().character
    res = client.post("/api/v1/characters", headers=headers,
                      json={"name": name.replace("_", " "), "hair_color": cfg.hair_colors[0].hex,
                            "shirt_color": cfg.shirt_colors[0].hex})
    return headers, res.json()["character"]["id"], token


# ---------------- Reset nhiệm vụ ----------------
def test_quest_daily_reset(client: TestClient, clock: FakeClock, monkeypatch: pytest.MonkeyPatch) -> None:
    data = get_game_data()
    offset = data.environment.clock.utc_offset_hours  # 7 → nửa đêm Việt Nam = 17:00 UTC

    # Hàm thuần: ranh giới ngày theo giờ địa phương
    assert day_key(datetime(2026, 12, 2, 16, 59), offset, 0) == date(2026, 12, 2)
    assert day_key(datetime(2026, 12, 2, 17, 0), offset, 0) == date(2026, 12, 3)
    assert next_reset(datetime(2026, 12, 2, 10, 0), offset, 0) == datetime(2026, 12, 2, 17, 0)
    # Chọn nhiệm vụ tất định: cùng ngày cùng người → giống nhau; đổi ngày → có thể khác
    a = pick_daily(data.quests.quests, "bac_can_cau", date(2026, 12, 2), 1, 2)
    assert a == pick_daily(data.quests.quests, "bac_can_cau", date(2026, 12, 2), 1, 2)
    assert len(a) == 2 and all(q.npc == "bac_can_cau" for q in a)

    headers, cid, _ = make_player(client, "lam_nhiem_vu")
    place(client, cid, "hub", 1040, 688)  # NPC giao nhiệm vụ ở Sảnh chính
    # Luôn tiến đồng hồ về phía trước (rate limiter dùng đồng hồ đơn điệu giả theo clock)
    base = (clock.start + timedelta(days=1)).replace(hour=10, minute=0, second=0, microsecond=0)  # 17:00 giờ VN
    clock.now = base
    today = client.get("/api/v1/quests", headers=headers).json()
    per_npc = data.quests.settings.per_npc_per_day
    assert len(today["quests"]) == per_npc * len(data.npcs.npcs)
    assert {q["status"] for q in today["quests"]} == {"offered"}
    assert today["resets_at"] == base.replace(hour=17).isoformat() + "Z"

    # Nhận một nhiệm vụ câu cá (bỏ qua bước đi tới NPC), câu đủ cá → hoàn thành
    fish_q = next(q for q in today["quests"] if q["npc_id"] == "bac_can_cau")
    with client.session_factory() as s:
        s.get(Quest, fish_q["id"]).status = "accepted"
        s.commit()
        qdef = data.quests.by_id()[fish_q["quest_id"]]
        tags = {"location": (qdef.filter.get("location") or ["lake"])[0],
                "rarity": (qdef.filter.get("rarity") or ["rare"])[0]}
        notices = []
        for _ in range(qdef.count):
            notices += record(s, cid, "fish_caught", 1, tags=tags)
        s.commit()
        assert any(n["type"] == "quest_completed" for n in notices)
        assert s.get(Quest, fish_q["id"]).status == "completed"

    # Nhận thưởng phải đứng gần NPC
    far = client.post(f"/api/v1/quests/{fish_q['id']}/claim", headers=headers, json={"x": 1040, "y": 688})
    assert far.json()["error_code"] == "TOO_FAR"
    monkeypatch.setattr(progress_service, "_near_npc", lambda *a, **k: None)
    clock.advance(1)
    coins_before = client.get("/api/v1/characters/me", headers=headers).json()["character"]["coins"]
    ok = client.post(f"/api/v1/quests/{fish_q['id']}/claim", headers=headers, json={"x": 1040, "y": 688})
    assert ok.status_code == 200, ok.text
    assert ok.json()["character"]["coins"] >= coins_before + qdef.reward.coins
    clock.advance(1)
    again = client.post(f"/api/v1/quests/{fish_q['id']}/claim", headers=headers, json={"x": 1040, "y": 688})
    assert again.json()["error_code"] == "QUEST_STATE"  # không nhận thưởng hai lần

    # Qua 0h giờ VN → bộ nhiệm vụ mới, tiến độ về 0; nhiệm vụ hôm qua hết hạn
    other = next(q for q in today["quests"] if q["id"] != fish_q["id"])
    with client.session_factory() as s:
        s.get(Quest, other["id"]).status = "accepted"
        s.commit()
    clock.now = base.replace(hour=17, second=1)
    tomorrow = client.get("/api/v1/quests", headers=headers).json()
    assert {q["id"] for q in tomorrow["quests"]}.isdisjoint({q["id"] for q in today["quests"]})
    assert all(q["status"] == "offered" and q["progress"] == 0 for q in tomorrow["quests"])
    clock.advance(1)
    expired = client.post(f"/api/v1/quests/{other['id']}/accept", headers=headers, json={"x": 1040, "y": 688})
    assert expired.json()["error_code"] == "QUEST_EXPIRED"
    # Hoạt động hôm nay không cộng vào nhiệm vụ hôm qua
    with client.session_factory() as s:
        record(s, cid, "fish_caught", 5, tags={"location": "lake", "rarity": "common"})
        s.commit()
        assert s.get(Quest, other["id"]).progress == 0


# ---------------- Thành tựu ----------------
def test_achievement_unlock(client: TestClient, clock: FakeClock) -> None:
    _, cid, _ = make_player(client, "san_thanh_tuu")
    with client.session_factory() as s:
        coins0 = s.get(Character, cid).coins
        n1 = record(s, cid, "fish_caught", 1, tags={"location": "lake", "rarity": "common"})
        s.commit()
        assert [n["id"] for n in n1 if n["type"] == "achievement"] == ["can_thu_tap_su"]
        assert s.get(Character, cid).coins == coins0 + 50

        # Lần sau không mở khóa lại, không thưởng lại
        n2 = record(s, cid, "fish_caught", 1, tags={"location": "lake", "rarity": "common"})
        s.commit()
        assert not [n for n in n2 if n["type"] == "achievement"]
        assert s.get(Character, cid).coins == coins0 + 50
        assert s.get(QuestProgress, (cid, "fish_caught")).value == 2

        # Chưa đạt ngưỡng thì chưa mở; đạt ngưỡng cộng dồn thì mở
        assert not record(s, cid, "crop_harvested", 19)
        n3 = record(s, cid, "crop_harvested", 1)
        assert [n["id"] for n in n3] == ["ban_tay_xanh"]

        # Bộ đếm kiểu "lớn nhất từng đạt": giảm điểm không làm mất thành tựu, không mở lại
        assert record_max(s, cid, "beauty_max", 499) == []
        assert [n["id"] for n in record_max(s, cid, "beauty_max", 520)] == ["kien_truc_su"]
        assert record_max(s, cid, "beauty_max", 300) == []
        s.commit()
        unlocked = set(s.scalars(select(Achievement.achievement_id).where(Achievement.character_id == cid)))
        # "Có nhà có cửa" mở ngay khi tạo nhân vật (được tặng nhà trên đảo riêng)
        assert unlocked == {"co_nha_co_cua", "can_thu_tap_su", "ban_tay_xanh", "kien_truc_su"}

    listing = client.get("/api/v1/achievements", headers={"Authorization": "Bearer x"})
    assert listing.status_code == 401


# ---------------- Kiểm tra tốc độ di chuyển ----------------
def test_speed_check() -> None:
    data = get_game_data()
    mv, world = data.actions.movement, data.world
    spawn = (world.spawn.x, world.spawn.y)

    # Đi bình thường 1 giây: ~150px là hợp lệ
    assert check_step(spawn, (spawn[0] + 140, spawn[1]), 1.0, mv, world) is None
    # Quá nhanh so với thời gian trôi qua
    assert check_step(spawn, (spawn[0], spawn[1] + 400), 0.5, mv, world) == "Di chuyển quá nhanh."
    # Đứng yên lâu rồi dịch chuyển xa: thời gian bị chặn trần nên vẫn bị bắt
    far = allowed_distance(10_000, mv)
    assert far == allowed_distance(mv.max_elapsed_seconds, mv)
    assert check_step((1040, 688), (51 * 32 + 16, 32 * 32 + 16), 3600, mv, world) == "Di chuyển quá nhanh."  # ~703px
    # Ô không đi được / số vô lý
    assert check_step(spawn, (5, 5), 60, mv, world) == "Vị trí không đi được."
    assert check_step(spawn, (math.nan, 10), 1, mv, world) == "Tọa độ không hợp lệ."
    assert check_step(spawn, (math.inf, 10), 1, mv, world) == "Tọa độ không hợp lệ."


def _recv_until(ws, kind: str, limit: int = 20) -> dict:
    for _ in range(limit):
        msg = ws.receive_json()
        if msg.get("type") == kind:
            return msg
    raise AssertionError(f"Không nhận được gói {kind}")


def test_websocket_auth_and_speed(client: TestClient, clock: FakeClock) -> None:
    _, cid, token = make_player(client, "chay_nhanh")
    place(client, cid, "hub", 1040, 688)
    old_factory = hub.session_factory
    hub.session_factory = client.session_factory
    try:
        # Không xác thực → bị từ chối
        with client.websocket_connect("/ws") as ws:
            ws.send_text(json.dumps({"type": "auth", "token": "sai"}))
            assert ws.receive_json()["code"] == 4001

        with client.websocket_connect("/ws") as ws:
            ws.send_text(json.dumps({"type": "auth", "token": token}))
            welcome = _recv_until(ws, "welcome")
            me = welcome["you"]
            assert me["id"] == cid and welcome["room"].startswith("zone:")

            # Bước nhỏ hợp lệ: được chấp nhận (không có gói correct)
            ws.send_text(json.dumps({"type": "move", "x": me["x"] + 10, "y": me["y"], "f": "right", "a": "walk"}))
            ws.send_text(json.dumps({"type": "ping", "t": 1}))
            assert _recv_until(ws, "pong")["t"] == 1
            assert hub.peers[cid].x == me["x"] + 10

            # Dịch chuyển tức thời 500px → server kéo về vị trí hợp lệ
            import time as _t
            _t.sleep(0.12)  # tránh bị bỏ qua do giới hạn tần suất gói vị trí
            ws.send_text(json.dumps({"type": "move", "x": me["x"] + 510, "y": me["y"], "f": "right", "a": "walk"}))
            correct = _recv_until(ws, "correct")
            assert correct["x"] == me["x"] + 10 and correct["reason"] == "Di chuyển quá nhanh."
            assert hub.peers[cid].x == me["x"] + 10
    finally:
        hub.session_factory = old_factory


def test_bad_coordinates_do_not_stop_realtime(client: TestClient, clock: FakeClock, monkeypatch: pytest.MonkeyPatch) -> None:
    """Tọa độ hỏng (NaN, vô cực, không phải số) bị bỏ qua: không ngắt người gửi, không làm chết vòng tick của mọi người."""
    monkeypatch.setattr(hub, "session_factory", client.session_factory)
    monkeypatch.setattr(get_game_data().realtime.websocket, "max_messages_per_second", 1000)  # test gửi dồn dập
    headers, cid, token = make_player(client, "toa_do_hong")
    house_id = client.get("/api/v1/houses/me", headers=headers).json()["house"]["id"]
    bad = ("NaN", "Infinity", "-Infinity", "1e999", "1" + "0" * 400, '"abc"', "null", "[]", "999999")
    with client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "auth", "token": token})
        _recv_until(ws, "welcome")

        def check(scene: str, pos: tuple[float, float]) -> None:
            ws.send_json({"type": "ping", "t": 1})
            _recv_until(ws, "pong")  # vẫn còn kết nối
            peer = hub.peers[cid]
            assert peer.scene == scene and (peer.x, peer.y) == pos
            client.portal.call(hub.tick)

        start = (hub.peers[cid].x, hub.peers[cid].y)
        for v in bad:  # bước vào nhà với tọa độ hỏng
            ws.send_text(f'{{"type":"scene","scene":"house:{house_id}","x":{v},"y":100}}')
            check("island", start)
            ws.send_text(f'{{"type":"scene","scene":"house:{house_id}","x":100,"y":{v}}}')
            check("island", start)
        ws.send_json({"type": "scene", "scene": f"house:{house_id}", "x": 208, "y": 432})
        check(f"house:{house_id}", (208, 432))
        for v in bad:  # đi lại trong nhà với tọa độ hỏng
            hub.peers[cid].last_move_msg = 0  # không để giới hạn tần suất che mất phép kiểm tra
            ws.send_text(f'{{"type":"move","x":{v},"y":100}}')
            check(f"house:{house_id}", (208, 432))


def test_chat_filter() -> None:
    banned = get_game_data().realtime.chat.banned_words
    text, flagged = filter_text("chào cả nhà, đm mệt quá", banned, "***")
    assert flagged and text == "chào cả nhà, *** mệt quá"
    text, flagged = filter_text("Óc Chó! ai đeo kính các bạn", banned, "***")
    assert text == "*** ai đeo kính các bạn"  # cụm 2 từ, không lọc nhầm "đeo", "các"
    assert filter_text("hôm nay câu được cá chép", banned, "***") == ("hôm nay câu được cá chép", False)


def test_path_blocking() -> None:
    """Không nhảy qua mặt hồ hay xuyên thân nhà, kể cả khi quãng đường thẳng nằm trong giới hạn tốc độ."""
    data = get_game_data()
    mv, world = data.actions.movement, data.world
    t = world.tile_size
    c = lambda tx, ty: (tx * t + t / 2, ty * t + t / 2)  # noqa: E731

    dock_end, west_shore = c(47, 13), c(40, 13)  # cách 224px theo đường thẳng, giữa là nước
    assert world.is_walkable(*dock_end) and world.is_walkable(*west_shore)
    assert check_step(dock_end, west_shore, 1.5, mv, world) == "Đường đi bị chặn."
    # Đủ thời gian để đi vòng quanh hồ (theo cầu xuống bờ nam rồi vòng lên) thì hợp lệ
    assert check_step(dock_end, west_shore, mv.max_elapsed_seconds, mv, world) is None

    # Đảo riêng: thân nhà là ô cố định không đi được → từ sân trước không xuyên ra sau nhà được
    home = data.home
    lot = home.home_lot
    garden = c(lot.x + 2, lot.y + 2)      # sân vườn trước nhà
    behind = c(lot.x + 2, lot.y - 1)      # bãi cỏ phía sau nhà
    assert home.is_walkable(*garden) and home.is_walkable(*behind)
    assert check_step(garden, behind, 0.6, mv, home) == "Đường đi bị chặn."
    assert check_step(garden, c(lot.x + 1, lot.y + 1), 5, mv, home) == "Vị trí không đi được."
    assert check_step(garden, behind, mv.max_elapsed_seconds, mv, home) is None  # đi vòng đủ thời gian
