"""Test ao cá: thả, vớt, cho ăn, lớn lên, nâng ao, bấm trùng, chỉ chủ ao mới thao tác được."""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.models import Character, InventoryItem, PondFish
from app.services.game_data import get_game_data
from app.services.inventory_service import add_item, quantity_of
from app.services.rate_limit import cooldowns, rate_limiter
from tests.conftest import FakeClock, place
from tests.test_gameplay_api import cast_at
from tests.test_islands import make_player

API = "/api/v1"
T = 32
POND = {"x": 10 * T + 16, "y": 13 * T + 16}   # đảo nhà: mép trên của ao
FAR = {"x": 672, "y": 340}                    # trước cửa nhà
FISH = "fish_ro_phi_hong"
BIG = "bigfish_ro_phi_hong"


class Owner:
    """Người chơi đứng cạnh ao nhà, có sẵn vài con cá trong túi."""

    def __init__(self, client: TestClient, clock: FakeClock, name: str = "chu_ao", fish: int = 2) -> None:
        self.client, self.clock = client, clock
        self.headers, self.cid, _ = make_player(client, name)
        place(client, self.cid, "home", **POND)
        with client.session_factory() as s:
            if fish:
                add_item(s, self.cid, FISH, fish)
            s.commit()

    def post(self, path: str, at: dict[str, float] = POND, wait: float = 1, **body):
        self.clock.advance(wait)
        return self.client.post(f"{API}/pond{path}", headers=self.headers, json={**at, **body})

    def release(self, code: str = FISH, **kw):
        return self.post("/release", item_code=code, **kw)

    def pond(self) -> dict:
        self.clock.advance(1)
        return self.client.get(f"{API}/pond", headers=self.headers).json()["pond"]

    def bag(self, code: str = FISH) -> int:
        with self.client.session_factory() as s:
            return quantity_of(s, self.cid, code)

    def set(self, **values) -> None:
        with self.client.session_factory() as s:
            c = s.get(Character, self.cid)
            for k, v in values.items():
                setattr(c, k, v)
            s.commit()

    def in_pond(self) -> int:
        with self.client.session_factory() as s:
            return s.scalar(select(func.count()).select_from(PondFish).where(PondFish.character_id == self.cid))


@pytest.fixture()
def owner(client: TestClient, clock: FakeClock) -> Owner:
    return Owner(client, clock)


def test_release_and_take(owner: Owner) -> None:
    assert owner.pond() == {"level": 1, "capacity": 8, "next": {"level": 2, "capacity": 12, "price": 1500},
                            "can_feed": False, "fish": []}
    res = owner.release()
    assert res.status_code == 200, res.text
    assert res.json()["inventory"] == [{"item_code": FISH, "quantity": 1}]
    (fish,) = owner.pond()["fish"]  # đọc lại từ server: vẫn còn trong ao
    assert (fish["fish_id"], fish["size"], fish["hungry"], fish["id"]) == ("ro_phi_hong", 0, True, res.json()["fish_added"])

    # Cá chưa lớn vớt lên lúc nào cũng được, về lại cá thường
    res = owner.post(f"/{fish['id']}/take")
    assert res.status_code == 200, res.text
    assert (owner.bag(), owner.in_pond()) == (2, 0)
    # Vớt lại đúng con đó: không có con thứ hai
    again = owner.post(f"/{fish['id']}/take")
    assert again.status_code == 404 and again.json()["error_code"] == "FISH_NOT_FOUND"
    assert owner.bag() == 2


def test_release_refusals(owner: Owner) -> None:
    crop = next(c for c in get_game_data().items if c.startswith("crop_"))
    with owner.client.session_factory() as s:
        add_item(s, owner.cid, crop, 1)
        s.commit()
    assert owner.release(crop).json()["error_code"] == "NOT_A_FISH"
    assert owner.release("fish_khong_co").json()["error_code"] == "NOT_A_FISH"
    none = owner.release("fish_koi_dao")  # không có trong túi
    assert none.status_code == 409 and none.json()["error_code"] == "NOT_ENOUGH_ITEMS"
    assert "không đủ" in none.json()["message"]
    # Mã "cá lớn" không tự nhiên mà có
    assert owner.release(BIG).json()["error_code"] == "NOT_ENOUGH_ITEMS"
    assert (owner.bag(), owner.in_pond()) == (2, 0)


def test_pond_full(client: TestClient, clock: FakeClock) -> None:
    owner = Owner(client, clock, fish=9)
    for _ in range(8):
        assert owner.release().status_code == 200
    full = owner.release()
    assert full.status_code == 409 and full.json()["error_code"] == "POND_FULL" and "Ao đã đủ 8 con" in full.json()["message"]
    assert (owner.bag(), owner.in_pond()) == (1, 8)
    # Nâng ao thì thả tiếp được
    owner.set(coins=1500)
    assert owner.post("/upgrade", level=2).status_code == 200
    assert owner.release().status_code == 200
    assert (owner.bag(), owner.in_pond()) == (0, 9)


def test_release_anywhere_but_manage_only_at_the_pond(owner: Owner) -> None:
    fid = owner.release().json()["fish_added"]
    # Đứng ngoài Sảnh vẫn gửi cá vừa câu về ao được, nhưng không vớt, không cho ăn
    place(owner.client, owner.cid, "hub", 1040, 688)
    hub = {"x": 1040, "y": 688}
    sent = owner.release(at=hub)
    assert sent.status_code == 200 and "gửi về ao nhà" in sent.json()["message"]
    for path in (f"/{fid}/take", "/feed"):
        assert owner.post(path, at=hub).json()["error_code"] == "WRONG_MAP"
    # Trên đảo nhà nhưng đứng xa ao
    place(owner.client, owner.cid, "home", **FAR)
    for path, body in ((f"/{fid}/take", {}), ("/feed", {}), ("/upgrade", {"level": 2})):
        assert owner.post(path, at=FAR, **body).json()["error_code"] == "NOT_NEAR_POND"
    assert owner.in_pond() == 2


def test_feed_once_a_day_and_grow(owner: Owner) -> None:
    empty = owner.post("/feed")
    assert empty.status_code == 409 and empty.json()["error_code"] == "POND_EMPTY"
    fid = owner.release().json()["fish_added"]

    # Chưa ăn thì không lớn
    owner.clock.advance(10 * 24 * 3600)
    place(owner.client, owner.cid, "home", **POND)
    (fish,) = owner.pond()["fish"]
    assert (fish["growth"], fish["size"], fish["hungry"]) == (0, 0, True)

    fed = owner.post("/feed")
    assert fed.status_code == 200 and fed.json()["pond"]["can_feed"] is False
    again = owner.post("/feed")
    assert again.status_code == 409 and again.json()["error_code"] == "ALREADY_FED"

    # Ăn một bữa chỉ no 24 giờ: bỏ đói 5 ngày cũng chỉ lớn thêm 24 giờ, và cá vẫn sống
    owner.clock.advance(5 * 24 * 3600)
    (fish,) = owner.pond()["fish"]
    assert fish["growth"] == pytest.approx(24 / 120, abs=0.001) and fish["hungry"] is True

    sizes = []
    for _ in range(5):
        place(owner.client, owner.cid, "home", **POND)
        assert owner.post("/feed").status_code == 200
        owner.clock.advance(24 * 3600)
        sizes.append(owner.pond()["fish"][0]["size"])
    assert sizes == [1, 1, 1, 2, 2]  # 48 giờ thành cỡ vừa, 120 giờ thành cỡ lớn

    # Cá lớn bán được giá gấp 1,5 lần; thả lại thì vẫn là cá lớn
    place(owner.client, owner.cid, "home", **POND)
    assert owner.post(f"/{fid}/take").status_code == 200
    assert (owner.bag(), owner.bag(BIG)) == (1, 1)
    items = get_game_data().items
    assert items[BIG].sell_price == items[FISH].sell_price * 1.5
    assert owner.release(BIG).json()["pond"]["fish"][0]["size"] == 2


def test_sell_big_fish(owner: Owner) -> None:
    with owner.client.session_factory() as s:
        add_item(s, owner.cid, BIG, 1)
        s.commit()
    place(owner.client, owner.cid, "hub", 1168, 670)
    owner.clock.advance(1)
    res = owner.client.post(f"{API}/shop/sell", headers=owner.headers,
                            json={"x": 1168, "y": 670, "shop_id": "fish", "item_code": BIG, "quantity": 1})
    assert res.status_code == 200 and "45 xu" in res.json()["message"], res.text


def test_upgrade(owner: Owner) -> None:
    owner.set(coins=100)
    poor = owner.post("/upgrade", level=2)
    assert poor.status_code == 409 and poor.json()["error_code"] == "NOT_ENOUGH_COINS"
    owner.set(coins=20000)
    assert owner.post("/upgrade", level=2).json()["character"]["coins"] == 18500
    # Bấm trùng (vẫn xin lên cấp 2): không trừ xu lần nữa. Nhảy cóc cấp cũng không được
    assert owner.post("/upgrade", level=2).json()["error_code"] == "POND_LEVEL_CHANGED"
    assert owner.post("/upgrade", level=4).json()["error_code"] == "POND_LEVEL_CHANGED"
    assert owner.post("/upgrade", level=3).json()["pond"]["capacity"] == 16
    last = owner.post("/upgrade", level=4).json()
    assert (last["pond"]["capacity"], last["pond"]["next"], last["character"]["coins"]) == (20, None, 5500)
    assert owner.post("/upgrade", level=5).json()["error_code"] == "POND_MAX"


def test_double_click_is_ignored(owner: Owner) -> None:
    # Bấm hai cái liền tay: cái sau bị chặn bởi cooldown
    assert owner.release().status_code == 200
    assert owner.release(wait=0).status_code == 429
    assert (owner.bag(), owner.in_pond()) == (1, 1)


def test_parallel_requests_never_duplicate_fish(client: TestClient, clock: FakeClock,
                                                monkeypatch: pytest.MonkeyPatch) -> None:
    """Bỏ qua cooldown và gửi dồn cùng lúc: tổng số cá (túi + ao) không đổi."""
    owner = Owner(client, clock, fish=1)
    monkeypatch.setattr(cooldowns, "hit", lambda *a: None)
    monkeypatch.setattr(rate_limiter, "hit", lambda *a: None)
    clock.advance(1)

    def send(path: str, **body) -> int:
        try:
            return client.post(f"{API}/pond{path}", headers=owner.headers, json={**POND, **body}).status_code
        except Exception:  # SQLite báo khóa khi quá đông: thao tác coi như thất bại
            return 0

    with ThreadPoolExecutor(6) as pool:
        codes = list(pool.map(lambda _: send("/release", item_code=FISH), range(6)))
    assert codes.count(200) == 1, codes
    assert (owner.bag(), owner.in_pond()) == (0, 1)
    fid = owner.pond()["fish"][0]["id"]
    with ThreadPoolExecutor(6) as pool:
        codes = list(pool.map(lambda _: send(f"/{fid}/take"), range(6)))
    assert codes.count(200) == 1, codes
    assert (owner.bag(), owner.in_pond()) == (1, 0)


def test_take_needs_bag_room(owner: Owner, monkeypatch: pytest.MonkeyPatch) -> None:
    fid = owner.release().json()["fish_added"]
    with owner.client.session_factory() as s:
        row = s.scalar(select(InventoryItem).where(InventoryItem.character_id == owner.cid, InventoryItem.item_code == FISH))
        row.quantity = 9999
        s.commit()
    full = owner.post(f"/{fid}/take")
    assert full.status_code == 409 and full.json()["error_code"] == "BAG_FULL"
    assert owner.in_pond() == 1  # cá vẫn ở trong ao


def test_someone_elses_pond(owner: Owner) -> None:
    fid = owner.release().json()["fish_added"]
    thief = Owner(owner.client, owner.clock, name="ke_trom", fish=0)
    res = thief.post(f"/{fid}/take")
    assert res.status_code == 403 and res.json()["error_code"] == "NOT_YOUR_POND"
    res = owner.client.put(f"{API}/pond/{fid}/name", headers=thief.headers, json={"name": "Của tôi"})
    assert res.status_code == 403
    assert (thief.bag(), owner.in_pond()) == (0, 1)
    assert owner.client.get(f"{API}/pond").status_code == 401


def test_rename(owner: Owner) -> None:
    fid = owner.release().json()["fish_added"]

    def rename(name: str):
        owner.clock.advance(1)
        return owner.client.put(f"{API}/pond/{fid}/name", headers=owner.headers, json={"name": name})

    assert rename("  Bé   Bông ").json()["pond"]["fish"][0]["nickname"] == "Bé Bông"
    assert rename(get_game_data().realtime.chat.banned_words[0]).json()["error_code"] == "BAD_NAME"
    assert rename("").json()["pond"]["fish"][0]["nickname"] is None
    assert rename("x" * 65).status_code == 422


def test_friends_see_the_pond(owner: Owner) -> None:
    owner.release()
    friend_h, friend_id, _ = make_player(owner.client, "ban_ngam_ao")
    place(owner.client, friend_id, "hub", 1040, 688)
    place(owner.client, owner.cid, "hub", 1050, 688)
    view = owner.client.get(f"{API}/islands/{owner.cid}", headers=friend_h)
    assert view.status_code == 200, view.text
    assert [f["fish_id"] for f in view.json()["pond"]["fish"]] == ["ro_phi_hong"]


def test_cannot_fish_in_home_pond(owner: Owner) -> None:
    owner.clock.advance(1)
    res = owner.client.post(f"{API}/fishing/cast", headers=owner.headers, json=cast_at(POND, facing="down"))
    assert res.status_code == 409 and res.json()["error_code"] == "HOME_POND"
    # Bờ biển của đảo nhà thì vẫn câu được
    beach = {"x": 2 * T + 16, "y": 13 * T + 16}
    place(owner.client, owner.cid, "home", **beach)
    owner.clock.advance(5)
    res = owner.client.post(f"{API}/fishing/cast", headers=owner.headers, json=cast_at(beach))
    assert res.status_code == 200 and res.json()["location"] == "sea"
