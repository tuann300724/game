"""Đồng hồ ngày/đêm và thời tiết của đảo.

Tất cả là hàm thuần của thời gian thực trên server + số liệu trong data/environment.json:
mọi người chơi luôn thấy cùng giờ, cùng thời tiết, không cần lưu gì vào database.
"""
from __future__ import annotations

import hashlib
import math
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from app.services.game_data import EnvironmentConfig, PhaseDef, SeasonDef, WeatherVariant


@dataclass(frozen=True)
class GameClock:
    day: int
    hour: int
    minute: int
    hour_float: float
    phase: PhaseDef


def game_clock(now: datetime, cfg: EnvironmentConfig) -> GameClock:
    """Giờ trong game. Với day_length_minutes=1440 thì trùng giờ thực theo utc_offset_hours."""
    clock = cfg.clock
    real_minutes = (now - clock.epoch).total_seconds() / 60 + clock.utc_offset_hours * 60
    game_minutes = real_minutes * 1440 / clock.day_length_minutes
    day = math.floor(game_minutes / 1440)
    minute_of_day = game_minutes - day * 1440
    hour_float = minute_of_day / 60
    phase = next(p for p in cfg.phases if p.start_hour <= hour_float < p.end_hour)
    return GameClock(day=day, hour=int(hour_float), minute=int(minute_of_day % 60), hour_float=hour_float, phase=phase)


def season_at(now: datetime, cfg: EnvironmentConfig) -> SeasonDef:
    """Mùa hiện tại, tính theo ngày trong game."""
    seasons = cfg.seasons
    return seasons.order[math.floor(game_clock(now, cfg).day / seasons.length_days) % len(seasons.order)]


def hour_in_ranges(hour: float, ranges: list[tuple[float, float]]) -> bool:
    """Giờ có nằm trong một trong các khoảng [start, end) không; hỗ trợ khoảng qua nửa đêm như (19, 5)."""
    for start, end in ranges:
        if start <= end:
            if start <= hour < end:
                return True
        elif hour >= start or hour < end:
            return True
    return False


class WeatherTimeline:
    """Thời tiết theo từng khung giờ cố định (slot), chọn bằng hash có seed — tất định cho mọi người."""

    def __init__(self, cfg: EnvironmentConfig) -> None:
        self.cfg = cfg
        self.epoch = cfg.clock.epoch
        self.slot = timedelta(minutes=cfg.weather.slot_minutes)
        self.seed = cfg.weather.seed
        self.variants = {t.id: t.variants for t in cfg.weather.types}

    def slot_index(self, t: datetime) -> int:
        return math.floor((t - self.epoch) / self.slot)

    def slot_start(self, index: int) -> datetime:
        return self.epoch + self.slot * index

    def weather_for_slot(self, index: int) -> str:
        digest = hashlib.sha256(f"{self.seed}:{index}".encode()).digest()
        u = int.from_bytes(digest[:8], "big") / 2**64
        chances = season_at(self.slot_start(index), self.cfg).weather
        acc = 0.0
        for weather, chance in chances.items():
            acc += chance
            if u < acc:
                return weather
        return next(iter(chances))

    def weather_at(self, t: datetime) -> str:
        return self.weather_for_slot(self.slot_index(t))

    def variant_for_slot(self, index: int, weather: str) -> WeatherVariant:
        """Kiểu cụ thể trong slot. Dùng phần hash khác nên thêm/bớt kiểu không làm đổi loại thời tiết của slot."""
        start = self.slot_start(index)
        season, hour = season_at(start, self.cfg).id, game_clock(start, self.cfg).hour_float
        options = [
            v for v in self.variants[weather]
            if (not v.seasons or season in v.seasons) and (not v.hours or hour_in_ranges(hour, v.hours))
        ]
        digest = hashlib.sha256(f"{self.seed}:variant:{index}".encode()).digest()
        left = int.from_bytes(digest[:8], "big") / 2**64 * sum(v.weight for v in options)
        for v in options:
            left -= v.weight
            if left < 0:
                return v
        return options[-1]

    def variant_at(self, t: datetime) -> WeatherVariant:
        return self.variant_for_slot(self.slot_index(t), self.weather_at(t))

    def last_rain(self, t: datetime) -> tuple[datetime, datetime | None, float] | None:
        """Đợt mưa đang rơi hoặc vừa tạnh mà đất còn ướt: (bắt đầu, tạnh lúc, độ ướt 0..1). None nếu đất đã khô."""
        rules = self.cfg.puddles
        index = self.slot_index(t)
        dry_from = t - timedelta(minutes=rules.dry_minutes)
        last = index
        while self.weather_for_slot(last) != "rain":
            if self.slot_start(last) <= dry_from:
                return None
            last -= 1
        # Lùi về đầu đợt mưa; mưa đủ lâu thì vũng đã đầy nên không cần tìm xa hơn
        first, wet = last, self.variant_for_slot(last, "rain").wet
        while self.slot_start(first) > t - timedelta(minutes=rules.fill_minutes + rules.dry_minutes) \
                and self.weather_for_slot(first - 1) == "rain":
            first -= 1
            wet = max(wet, self.variant_for_slot(first, "rain").wet)
        ended = None if last == index else self.slot_start(last + 1)
        return self.slot_start(first), ended, min(1.0, wet)

    def next_change(self, t: datetime) -> datetime:
        """Thời điểm bắt đầu slot kế tiếp (ranh giới có thể đổi thời tiết)."""
        return self.slot_start(self.slot_index(t) + 1)


def environment_payload(now: datetime, cfg: EnvironmentConfig) -> dict[str, Any]:
    """Thông tin môi trường gửi cho client."""
    clock = game_clock(now, cfg)
    timeline = WeatherTimeline(cfg)
    season = season_at(now, cfg)
    index = timeline.slot_index(now)
    current = timeline.weather_at(now)
    variant = timeline.variant_at(now)
    spell = timeline.last_rain(now)
    rain = None if spell is None else {
        "started_at": spell[0].isoformat() + "Z",
        "ended_at": spell[1].isoformat() + "Z" if spell[1] else None,
        "wet": spell[2],
        "fill_minutes": cfg.puddles.fill_minutes,
        "dry_minutes": cfg.puddles.dry_minutes,
    }
    forecast = []
    for i in range(1, cfg.weather.forecast_slots + 1):
        w = timeline.weather_for_slot(index + i)
        forecast.append({"from": timeline.slot_start(index + i).isoformat() + "Z", "weather": w,
                         "name": timeline.variant_for_slot(index + i, w).name})
    return {
        "server_time": now.isoformat() + "Z",
        "day_length_minutes": cfg.clock.day_length_minutes,
        "clock": {"day": clock.day, "hour": clock.hour, "minute": clock.minute, "hour_float": round(clock.hour_float, 4)},
        "phase": {"id": clock.phase.id, "name": clock.phase.name, "tint": clock.phase.tint, "alpha": clock.phase.alpha},
        "season": {"id": season.id, "name": season.name},
        # id: loại gốc dùng cho luật chơi; variant: kiểu cụ thể để hiển thị
        "weather": {"id": current, "variant": variant.id, "name": variant.name, "icon": variant.icon},
        # Đợt mưa gần nhất để mọi máy thấy cùng những vũng nước; null khi đất đã khô
        "rain": rain,
        "next_weather_change_at": timeline.next_change(now).isoformat() + "Z",
        "forecast": forecast,
    }
