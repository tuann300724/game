"""Việc làm ở Thành phố Mây Xanh: giao hàng, giới hạn lượt, lương và bậc nghề."""
from __future__ import annotations

from threading import Barrier, Thread

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.models import CurrencyTransaction, JobProgress, WardrobeItem
from app.services import fishing_service, jobs_service
from app.services.game_data import get_game_data
from tests.conftest import FakeClock
from tests.test_city import API, Traveler

JOBS = get_game_data().jobs
OFFICE = JOBS.delivery.building


class Worker(Traveler):
    def board(self) -> dict:
        return self.call("GET", f"{API}/jobs").json()

    def start(self, job: str = "delivery"):
        return self.call("POST", f"{API}/jobs/{job}/start", self.pos)

    def finish(self, shift_id: int, **body):
        return self.call("POST", f"{API}/jobs/shifts/{shift_id}/finish", {**self.pos, **body})

    def paid(self) -> list[int]:
        with self.client.session_factory() as db:
            return list(db.scalars(select(CurrencyTransaction.delta).where(
                CurrencyTransaction.character_id == self.id, CurrencyTransaction.reason == "job_pay")))

    def set_completed(self, job: str, n: int) -> None:
        with self.client.session_factory() as db:
            db.merge(JobProgress(character_id=self.id, job=job, completed=n))
            db.commit()


@pytest.fixture()
def worker(client: TestClient) -> Worker:
    w = Worker(client, "nhanvien")
    w.stand("city", OFFICE)
    return w


def deliver(w: Worker, clock: FakeClock, seconds: float = 8) -> dict:
    """Một lượt giao trọn vẹn."""
    w.stand("city", OFFICE)
    clock.advance(2)
    shift = w.start().json()["shift"]
    clock.advance(seconds)
    w.stand("city", shift["task"]["to"])
    return w.finish(shift["id"]).json()


def test_delivery_pays_once(worker: Worker, clock: FakeClock) -> None:
    before = worker.coins()
    res = worker.start().json()
    shift = res["shift"]
    assert shift["task"]["to"] in JOBS.delivery.destinations and shift["turn"] == 1
    assert worker.board()["active"]["id"] == shift["id"]
    # Đứng ở bưu cục thì chưa giao được
    clock.advance(3)
    assert worker.finish(shift["id"]).json()["error_code"] == "TOO_FAR" and worker.paid() == []
    worker.stand("city", shift["task"]["to"])
    clock.advance(3)
    done = worker.finish(shift["id"]).json()
    assert done["done"] and done["pay"] > 0 and done["character"]["coins"] == before + done["pay"]
    clock.advance(2)
    assert worker.finish(shift["id"]).json()["error_code"] == "SHIFT_CLOSED"
    assert worker.paid() == [done["pay"]] and worker.board()["active"] is None
    assert worker.board()["jobs"]["delivery"]["completed"] == 1


def test_two_finishes_at_once_pay_once(worker: Worker, clock: FakeClock) -> None:
    shift = worker.start().json()["shift"]
    clock.advance(5)
    worker.stand("city", shift["task"]["to"])
    gate, codes = Barrier(2), []

    def send() -> None:
        gate.wait()
        codes.append(worker.finish(shift["id"]).status_code)

    threads = [Thread(target=send) for _ in range(2)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert codes.count(200) == 1 and len(worker.paid()) == 1


def test_start_again_returns_same_shift(worker: Worker, clock: FakeClock) -> None:
    first = worker.start().json()["shift"]
    clock.advance(1)
    assert worker.start().json()["shift"] == first
    assert worker.board()["jobs"]["delivery"]["turns_left"] == JOBS.daily_turns - 1


def test_daily_limit_and_reset(worker: Worker, clock: FakeClock) -> None:
    places = [deliver(worker, clock) for _ in range(JOBS.daily_turns)]
    assert all(p["done"] for p in places)
    worker.stand("city", OFFICE)
    clock.advance(2)
    assert worker.start().json()["error_code"] == "NO_TURNS_LEFT"
    assert worker.board()["jobs"]["delivery"]["turns_left"] == 0 and len(worker.paid()) == JOBS.daily_turns
    # Sang ngày mới lại đủ lượt
    clock.advance(24 * 3600)
    assert worker.start().json()["ok"]


def test_late_delivery_uses_turn_without_pay(worker: Worker, clock: FakeClock) -> None:
    shift = worker.start().json()["shift"]
    clock.advance(600)
    worker.stand("city", shift["task"]["to"])
    res = worker.finish(shift["id"]).json()
    assert res["done"] is False and res["pay"] == 0 and worker.paid() == []
    board = worker.board()
    assert board["active"] is None
    assert board["jobs"]["delivery"] == board["jobs"]["delivery"] | {"completed": 0, "turns_left": JOBS.daily_turns - 1}


def test_faster_pays_more(worker: Worker) -> None:
    rank = JOBS.ranks[0]
    assert jobs_service.speed_score(5, 40, 0.4) == 1 and jobs_service.speed_score(40, 40, 0.4) == 0
    assert jobs_service.delivery_pay(40, 1, rank) > jobs_service.delivery_pay(40, 0.3, rank) > jobs_service.delivery_pay(40, 0, rank)


def test_must_stand_at_post_office(worker: Worker, clock: FakeClock) -> None:
    worker.stand("city", "Lumi Basic")
    assert worker.start().json()["error_code"] == "TOO_FAR"
    worker.stand("hub", "Trạm Xe Làng")
    clock.advance(2)
    assert worker.start().json()["error_code"] == "WRONG_MAP"
    assert worker.start("lam_vua").json()["error_code"] == "UNKNOWN_JOB"


def test_not_someone_elses_shift(worker: Worker, client: TestClient, clock: FakeClock) -> None:
    shift = worker.start().json()["shift"]
    other = Worker(client, "nguoikhac")
    other.stand("city", shift["task"]["to"])
    clock.advance(3)
    assert other.finish(shift["id"]).json()["error_code"] == "SHIFT_NOT_FOUND"


def test_rank_up_gives_uniform_and_better_pay(worker: Worker, clock: FakeClock) -> None:
    second = JOBS.ranks[1]
    worker.set_completed("delivery", second.turns - 1)
    res = deliver(worker, clock)
    assert res["rank_up"]["rank"] == second.name
    code = JOBS.delivery.uniforms[second.id]
    with worker.client.session_factory() as db:
        assert db.get(WardrobeItem, (worker.id, code)) is not None
    assert worker.board()["jobs"]["delivery"]["rank"]["id"] == second.id
    assert jobs_service.delivery_pay(30, 1, second) > jobs_service.delivery_pay(30, 1, JOBS.ranks[0])


def fishing_coins_per_second() -> float:
    """Câu cá bằng cần tre ở hồ, chơi giỏi: tiền bán trung bình mỗi giây (đã trừ mồi giun và phí sửa cần)."""
    cfg = get_game_data().fish
    fish, rod, worm = cfg.fish_by_id(), cfg.rods[0], cfg.baits_by_id()["worm"]
    worth = []  # cá vừa câu bán ngay: tươi ×1,2 và cỡ trung bình ×0,975
    for hour in (3, 8, 13, 20):
        probs = fishing_service.fish_probabilities(cfg, "lake", hour, "sunny", 1, worm, 0.7)
        worth.append(sum(fish[k].price * 1.17 * p for k, p in probs.items()))
    game = cfg.locations["lake"].minigame
    reel = (1 - cfg.minigame_physics.start_progress) / game.progress_gain + 2  # thêm 2 giây bắt nhịp
    cycle = 1.5 + sum(rod.bite_seconds) / 2 * (1 - worm.bite_faster) + reel
    return (sum(worth) / len(worth) - worm.price - rod.repair_cost / rod.durability) / cycle


def test_delivery_income_on_par_with_fishing() -> None:
    """Lượt giao nhanh nhất có thể (chạy thẳng, quay về ngay) không lời hơn câu cá, nhưng cũng không bèo."""
    fishing, data = fishing_coins_per_second(), get_game_data()
    speed = data.actions.movement.speed_px_per_sec / data.city.tile_size
    best = []
    for name, tiles in data.delivery_tiles.items():
        trip = 2 * tiles / speed + 4  # đi, về và 4 giây nói chuyện
        best.append(jobs_service.delivery_pay(tiles, 1, JOBS.ranks[-1]) / trip)
        assert best[-1] <= fishing, (name, best[-1], fishing)
        assert tiles / speed < jobs_service.delivery_seconds(tiles) * 0.6, name  # đi bộ dư thời gian
    assert min(best) > fishing * 0.5


# ---------- Pha trà sữa ----------
TEA = JOBS.milk_tea


def perfect(shift: dict) -> list[dict]:
    return [{k: o[k] for k in jobs_service.TEA_PARTS} for o in shift["task"]["orders"]]


def spoil(drinks: list[dict], n: int) -> list[dict]:
    """Pha sai n phần đầu tiên."""
    out = [dict(d) for d in drinks]
    for i in range(n):
        out[i // 3][jobs_service.TEA_PARTS[i % 3]] = "sai"
    return out


def brew(w: Worker, clock: FakeClock, wrong: int = 0, seconds: float = 20) -> dict:
    w.stand("city", TEA.building)
    clock.advance(2)
    shift = w.start("milk_tea").json()["shift"]
    clock.advance(seconds)
    return w.finish(shift["id"], drinks=spoil(perfect(shift), wrong)).json()


def test_tea_orders_come_from_server(worker: Worker, clock: FakeClock) -> None:
    worker.stand("city", TEA.building)
    orders = worker.start("milk_tea").json()["shift"]["task"]["orders"]
    assert len(orders) == TEA.customers and len({o["guest"] for o in orders}) == TEA.customers
    for o in orders:
        assert o["tea"] in {t.id for t in TEA.teas} and o["topping"] in {t.id for t in TEA.toppings} and o["ice"] in {t.id for t in TEA.ices}


def test_more_correct_and_faster_pays_more(worker: Worker, clock: FakeClock) -> None:
    best, sloppy, slow = brew(worker, clock), brew(worker, clock, wrong=3), brew(worker, clock, seconds=70)
    assert best["pay"] > sloppy["pay"] > 0 and best["pay"] > slow["pay"] > 0
    assert worker.paid() == [best["pay"], sloppy["pay"], slow["pay"]]


def test_mostly_wrong_tea_pays_nothing(worker: Worker, clock: FakeClock) -> None:
    res = brew(worker, clock, wrong=6)
    assert res["done"] is False and worker.paid() == []
    worker.stand("city", TEA.building)
    clock.advance(2)
    shift = worker.start("milk_tea").json()["shift"]
    clock.advance(5)
    assert worker.finish(shift["id"]).json()["done"] is False  # không gửi ly nào
    tea = worker.board()["jobs"]["milk_tea"]
    assert tea["completed"] == 0 and tea["turns_left"] == JOBS.daily_turns - 2


def test_one_job_at_a_time_and_separate_limits(worker: Worker, clock: FakeClock) -> None:
    for _ in range(JOBS.daily_turns):
        assert brew(worker, clock)["done"]
    clock.advance(2)
    assert worker.start("milk_tea").json()["error_code"] == "NO_TURNS_LEFT"
    worker.stand("city", OFFICE)
    clock.advance(2)
    assert worker.start().json()["ok"]  # hết lượt pha trà vẫn còn lượt giao hàng
    worker.stand("city", TEA.building)
    clock.advance(2)
    assert worker.start("milk_tea").json()["error_code"] == "JOB_BUSY"


def test_tea_income_on_par_with_fishing() -> None:
    """Pha nhanh nhất có thể: mỗi ly 4,5 giây đọc và bấm, thêm 4 giây nhận và trả việc."""
    parts = TEA.customers * 3
    rate = jobs_service.milk_tea_pay(parts, parts, 1, JOBS.ranks[-1]) / (TEA.customers * 4.5 + 4)
    assert fishing_coins_per_second() * 0.5 < rate <= fishing_coins_per_second()


def test_uniforms_are_gifts_only() -> None:
    data = get_game_data()
    sold = {e.code for s in data.shops.shops for e in s.catalog}
    for job in JOBS.jobs.values():
        assert set(job.uniforms) == {r.id for r in JOBS.ranks[1:]}
        assert not sold & set(job.uniforms.values())
