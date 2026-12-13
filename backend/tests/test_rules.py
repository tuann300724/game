"""Unit test quy tắc thuần của giai đoạn 3: cây lớn theo thời gian, héo khi thiếu nước, xác suất cá."""
from __future__ import annotations

import random
from collections import Counter
from datetime import datetime, timedelta

import pytest

from app.services.environment import WeatherTimeline, environment_payload, game_clock, hour_in_ranges, season_at
from app.services.farming_service import GrowthState, settle_growth, stage_index
from app.services.fishing_service import fish_probabilities, roll_fish
from app.services.game_data import CropDef, FarmingRules, get_game_data

T0 = datetime(2026, 12, 2, 8, 0, 0)
RULES = FarmingRules(reach_px=52, wet_duration_minutes=180, dry_growth_rate=0.35, wither_after_minutes=480)


class FixedWeather:
    """Thời tiết giả: cố định một kiểu, đổi slot mỗi giờ."""

    def __init__(self, weather: str) -> None:
        self.weather = weather

    def weather_at(self, t: datetime) -> str:
        return self.weather

    def next_change(self, t: datetime) -> datetime:
        return t.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)


class ScriptedWeather(FixedWeather):
    """Mưa trong các khung giờ chỉ định, còn lại nắng."""

    def __init__(self, rain_hours: set[datetime]) -> None:
        super().__init__("sunny")
        self.rain_hours = rain_hours

    def weather_at(self, t: datetime) -> str:
        return "rain" if t.replace(minute=0, second=0, microsecond=0) in self.rain_hours else "sunny"


def make_crop(grow_minutes: float = 60, stages: int = 4) -> CropDef:
    return CropDef.model_validate({
        "id": "test", "name": "Cây thử", "seed_price": 1, "sell_price": 1, "grow_minutes": grow_minutes,
        "stages": [f"GĐ{i}" for i in range(stages)], "yield": [1, 1], "exp": 1, "min_farming_level": 1,
        "shape": "root", "leaf": "#00ff00", "produce": "#ff0000",
    })


def planted(wet_until: datetime | None = None) -> GrowthState:
    return GrowthState(state="planted", growth_minutes=0, growth_updated_at=T0, wet_until=wet_until or T0)


def test_crop_stage_follows_time() -> None:
    crop = make_crop(grow_minutes=60, stages=4)
    weather = FixedWeather("sunny")

    # Tưới đủ nước (ẩm 3 giờ): lớn tốc độ 100%
    expected = {0: 0, 19: 0, 21: 1, 39: 1, 41: 2, 59: 2, 60: 3}
    for minutes, stage in expected.items():
        g = settle_growth(planted(T0 + timedelta(hours=3)), crop, RULES, T0 + timedelta(minutes=minutes), weather)
        assert stage_index(g.growth_minutes, crop) == stage, minutes

    # Quyết toán nhiều lần nhỏ cho cùng kết quả như một lần lớn (cây vẫn lớn khi offline)
    stepwise = planted(T0 + timedelta(hours=3))
    for m in range(5, 50, 5):
        settle_growth(stepwise, crop, RULES, T0 + timedelta(minutes=m), weather)
    once = settle_growth(planted(T0 + timedelta(hours=3)), crop, RULES, T0 + timedelta(minutes=45), weather)
    assert stepwise.growth_minutes == pytest.approx(once.growth_minutes) == pytest.approx(45)

    # Offline 10 ngày: cây chín và không héo dù đất khô từ lâu (cây chín thì chờ thu hoạch)
    g = settle_growth(planted(T0 + timedelta(hours=3)), crop, RULES, T0 + timedelta(days=10), weather)
    assert g.state == "planted"
    assert stage_index(g.growth_minutes, crop) == 3


def test_wither_and_slow_growth_without_water() -> None:
    crop = make_crop(grow_minutes=600)  # cây lâu chín để kịp héo
    sunny = FixedWeather("sunny")

    # Không tưới: lớn chậm (35%) và vẫn sống trước mốc 480 phút
    g = settle_growth(planted(), crop, RULES, T0 + timedelta(minutes=479), sunny)
    assert g.state == "planted"
    assert g.growth_minutes == pytest.approx(479 * RULES.dry_growth_rate)

    # Qua mốc 480 phút khô liên tục -> héo, đúng thời điểm
    g = settle_growth(planted(), crop, RULES, T0 + timedelta(minutes=481), sunny)
    assert g.state == "withered"
    assert g.withered_at == T0 + timedelta(minutes=480)

    # Tưới xong để khô: héo sau (thời gian ẩm + 480 phút), không sớm hơn
    g = settle_growth(planted(T0 + timedelta(minutes=180)), crop, RULES, T0 + timedelta(minutes=600), sunny)
    assert g.state == "planted"
    g = settle_growth(planted(T0 + timedelta(minutes=180)), crop, RULES, T0 + timedelta(minutes=661), sunny)
    assert g.state == "withered"

    # Mưa suốt: không bao giờ héo và lớn tốc độ 100%
    g = settle_growth(planted(), crop, RULES, T0 + timedelta(minutes=500), FixedWeather("rain"))
    assert g.state == "planted"
    assert g.growth_minutes == pytest.approx(500)

    # Một cơn mưa giữa chừng "tưới hộ": đất ẩm thêm 180 phút sau khi tạnh nên không héo ở mốc 481
    rain = ScriptedWeather({T0 + timedelta(hours=4)})  # mưa 12:00–13:00
    g = settle_growth(planted(), crop, RULES, T0 + timedelta(minutes=700), rain)
    assert g.state == "planted"
    assert g.wet_until == T0 + timedelta(hours=5, minutes=180)


def test_fish_probability_by_rarity_and_weather() -> None:
    cfg = get_game_data().fish
    noon, night = 12.0, 22.0

    # Cần câu cấp 1, hồ, buổi trưa: không có cá huyền thoại (cần cần câu cấp 3), cá đêm có xác suất 0
    probs = fish_probabilities(cfg, "lake", noon, "sunny", rod_level=1)
    assert sum(probs.values()) == pytest.approx(1)
    assert all(cfg.fish_by_id()[f].rarity != "legendary" for f in probs)
    assert "tre_dem" not in probs and "rong_ngoc" not in probs
    # Chỉ có cá hồ
    assert all("lake" in cfg.fish_by_id()[f].locations for f in probs)

    # Độ hiếm: cá thường > cá hiếm > cá huyền thoại (cùng điều kiện, cần câu cấp 3, ban đêm)
    probs = fish_probabilities(cfg, "lake", night, "sunny", rod_level=3)
    assert probs["ro_phi_hong"] > probs["tre_dem"] > probs["rong_ngoc"] > 0

    # Thời tiết ưa thích: Cá Chép Kẹo thích mưa -> khi mưa xác suất cao hơn khi nắng
    sunny = fish_probabilities(cfg, "lake", noon, "sunny", rod_level=1)
    rainy = fish_probabilities(cfg, "lake", noon, "rain", rod_level=1)
    assert rainy["chep_keo"] > sunny["chep_keo"]
    assert sunny["diec_bac"] > rainy["diec_bac"]  # cá thích nắng thì ngược lại

    # Cần câu tốt tăng tỉ lệ cá hiếm
    assert (fish_probabilities(cfg, "lake", noon, "sunny", 2)["koi_dao"]
            > fish_probabilities(cfg, "lake", noon, "sunny", 1)["koi_dao"])

    # Tần suất quay thực tế khớp xác suất lý thuyết (±1.5 điểm phần trăm)
    r = random.Random(42)
    n = 40_000
    counts = Counter(roll_fish(r, rainy) for _ in range(n))
    for fish_id, p in rainy.items():
        assert counts[fish_id] / n == pytest.approx(p, abs=0.015)

    # Không có cá phù hợp -> không quay ra gì
    assert roll_fish(r, {}) is None


def test_clock_and_weather_are_deterministic() -> None:
    env = get_game_data().environment
    t = datetime(2026, 12, 2, 13, 30)  # 13:30 UTC = 20:30 giờ Việt Nam
    c = game_clock(t, env)
    assert (c.hour, c.minute) == (20, 30)
    assert c.phase.id == "night"
    assert game_clock(datetime(2026, 12, 2, 3, 0), env).phase.id == "day"  # 10:00 sáng VN

    tl = WeatherTimeline(env)
    assert tl.weather_at(t) == WeatherTimeline(env).weather_at(t + timedelta(minutes=10))  # cùng slot
    assert tl.next_change(t) == datetime(2026, 12, 2, 14, 0)
    kinds = Counter(tl.weather_at(t + timedelta(hours=h)) for h in range(2000))
    assert 0.2 < kinds["rain"] / 2000 < 0.4  # gần với chance 0.3

    # Kiểu cụ thể (mưa phùn, sương mù...) luôn thuộc đúng loại gốc, đúng mùa, đúng giờ; kiểu nào cũng có lúc xuất hiện
    seen = set()
    for h in range(24 * 7 * 4 * 6):
        at = t + timedelta(hours=h)
        v = tl.variant_at(at)
        seen.add(v.id)
        assert v in tl.variants[tl.weather_at(at)]
        assert not v.seasons or season_at(at, env).id in v.seasons
        assert not v.hours or hour_in_ranges(game_clock(tl.slot_start(tl.slot_index(at)), env).hour_float, v.hours)
    assert seen == {v.id for w in env.weather.types for v in w.variants}
    payload = environment_payload(t, env)["weather"]
    assert payload["id"] == tl.weather_at(t) and payload["variant"] == tl.variant_at(t).id

    # Vũng nước: đang mưa thì chưa có giờ tạnh; tạnh rồi thì còn ướt tới khi khô hẳn
    start = tl.slot_start(tl.slot_index(t))
    rainy = next(i for i in range(5000) if tl.weather_at(start + timedelta(hours=i)) == "rain"
                 and tl.weather_at(start + timedelta(hours=i + 1)) != "rain")
    end = start + timedelta(hours=rainy + 1)
    dry = timedelta(minutes=env.puddles.dry_minutes)
    began, ended, wet = tl.last_rain(end - timedelta(minutes=1))
    assert began < end and ended is None and 0 < wet <= 1
    assert tl.last_rain(end + dry / 2) == (tl.last_rain(end)[0], end, wet)
    assert tl.last_rain(end + dry + timedelta(minutes=1)) is None or tl.weather_at(end + dry) == "rain"

    assert hour_in_ranges(23, [(19, 5)]) and hour_in_ranges(3, [(19, 5)]) and not hour_in_ranges(12, [(19, 5)])
