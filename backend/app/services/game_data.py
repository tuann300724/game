"""Nạp và kiểm tra số liệu cân bằng game từ thư mục data/.

Mọi file JSON được validate bằng Pydantic ngay khi khởi động: nếu số liệu sai,
server dừng với thông báo rõ ràng thay vì lỗi ngầm khi đang chơi.
"""
from __future__ import annotations

import hashlib
import json
import threading
from datetime import datetime
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError, field_validator, model_validator

from app.config import get_settings


class GameDataError(RuntimeError):
    """Lỗi khi số liệu trong data/ không hợp lệ."""


# ---------- character.json ----------
class ColorOption(BaseModel):
    hex: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    name: str


class ChoiceOption(BaseModel):
    id: str = Field(min_length=1, max_length=16)
    name: str
    icon: str = ""


class LookGroup(BaseModel):
    """Một nhóm lựa chọn ngoại hình (khuôn mặt, giày, phụ kiện...)."""
    name: str
    options: list[ChoiceOption] = Field(min_length=1)

    @property
    def id_set(self) -> set[str]:
        return {o.id for o in self.options}


class NameRules(BaseModel):
    min_length: int = Field(ge=1)
    max_length: int = Field(le=32)


class StartingStats(BaseModel):
    coins: int = Field(ge=0)
    level: int = Field(ge=1)
    exp: int = Field(ge=0)


class CharacterConfig(BaseModel):
    name_rules: NameRules
    starting_stats: StartingStats
    genders: list[ChoiceOption] = Field(min_length=1)
    body_types: list[ChoiceOption] = Field(min_length=1)
    hair_colors: list[ColorOption] = Field(min_length=1)
    shirt_colors: list[ColorOption] = Field(min_length=1)
    hair_styles: list[ChoiceOption] = Field(default_factory=lambda: [ChoiceOption(id="classic", name="Mặc định")])
    outfits: list[ChoiceOption] = Field(default_factory=lambda: [ChoiceOption(id="tee", name="Áo thun")])
    starting_items: dict[str, int] = Field(default_factory=dict)
    starting_rod_level: int = Field(default=1, ge=1)

    look_options: dict[str, LookGroup] = Field(default_factory=dict)

    @property
    def gender_id_set(self) -> set[str]:
        return {g.id.lower() for g in self.genders}

    @property
    def body_type_id_set(self) -> set[str]:
        return {b.id.lower() for b in self.body_types}

    @property
    def hair_style_id_set(self) -> set[str]:
        return {h.id.lower() for h in self.hair_styles}

    @property
    def outfit_id_set(self) -> set[str]:
        return {o.id.lower() for o in self.outfits}

    @property
    def hair_hex_set(self) -> set[str]:
        return {c.hex.lower() for c in self.hair_colors}

    @property
    def shirt_hex_set(self) -> set[str]:
        return {c.hex.lower() for c in self.shirt_colors}


# ---------- actions.json ----------
class MovementConfig(BaseModel):
    speed_px_per_sec: float = Field(gt=0)
    server_speed_tolerance: float = Field(ge=1)
    server_slack_px: float = Field(ge=0)
    max_elapsed_seconds: float = Field(gt=0)
    autosave_interval_seconds: float = Field(gt=0)
    autosave_min_distance_px: float = Field(ge=0)


class RateLimitRule(BaseModel):
    capacity: int = Field(ge=1)
    refill_per_second: float = Field(gt=0)


_REQUIRED_RATE_LIMITS = (
    "api_global", "auth", "character_create", "position_save", "fishing", "farm_action", "shop",
    "housing", "guestbook", "social", "admin", "travel", "island_view",
)
_REQUIRED_COOLDOWNS = ("position_save", "fishing_cast", "farm_action", "shop", "housing", "guestbook", "travel", "building_free")


class LoginProtection(BaseModel):
    max_failures: int = Field(ge=1)
    window_seconds: float = Field(gt=0)
    lock_seconds: float = Field(gt=0)


class ActionsConfig(BaseModel):
    movement: MovementConfig
    login_protection: LoginProtection
    cooldowns_seconds: dict[str, float]
    rate_limits: dict[str, RateLimitRule]

    @model_validator(mode="after")
    def _require_keys(self) -> "ActionsConfig":
        for key in _REQUIRED_RATE_LIMITS:
            if key not in self.rate_limits:
                raise ValueError(f"Thiếu rate_limits.{key}")
        for key in _REQUIRED_COOLDOWNS:
            if key not in self.cooldowns_seconds:
                raise ValueError(f"Thiếu cooldowns_seconds.{key}")
        return self


# ---------- leveling.json / skills.json ----------
class ExpCurve(BaseModel):
    base: int = Field(ge=1)
    growth: float = Field(ge=1)


class LevelingConfig(BaseModel):
    max_level: int = Field(ge=1)
    exp_curve: ExpCurve

    def exp_to_next(self, level: int) -> int:
        """Số exp cần để lên cấp tiếp theo tính từ cấp `level` (0 nếu đã tối đa)."""
        if level >= self.max_level:
            return 0
        return int(round(self.exp_curve.base * self.exp_curve.growth ** (level - 1)))


class SkillDef(BaseModel):
    name: str


class SkillsConfig(LevelingConfig):
    skills: dict[str, SkillDef]

    @model_validator(mode="after")
    def _required(self) -> "SkillsConfig":
        for key in ("fishing", "farming"):
            if key not in self.skills:
                raise ValueError(f"Thiếu kỹ năng '{key}'")
        return self


# ---------- environment.json ----------
class ClockConfig(BaseModel):
    day_length_minutes: float = Field(gt=0)
    utc_offset_hours: float = Field(ge=-12, le=14)
    epoch: datetime

    @field_validator("epoch")
    @classmethod
    def _naive(cls, v: datetime) -> datetime:
        if v.tzinfo is not None:
            raise ValueError("epoch phải là thời điểm UTC không kèm múi giờ")
        return v


class PhaseDef(BaseModel):
    id: str
    name: str
    start_hour: float = Field(ge=0, le=24)
    end_hour: float = Field(ge=0, le=24)
    tint: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    alpha: float = Field(ge=0, le=1)


class WeatherType(BaseModel):
    id: Literal["sunny", "rain"]
    name: str
    chance: float = Field(gt=0, le=1)


class WeatherConfig(BaseModel):
    slot_minutes: int = Field(ge=1)
    seed: int
    forecast_slots: int = Field(ge=0, le=24)
    types: list[WeatherType] = Field(min_length=1)

    @model_validator(mode="after")
    def _sum(self) -> "WeatherConfig":
        total = sum(t.chance for t in self.types)
        if abs(total - 1) > 1e-6:
            raise ValueError(f"Tổng xác suất thời tiết phải bằng 1 (đang là {total})")
        return self


class EnvironmentConfig(BaseModel):
    clock: ClockConfig
    phases: list[PhaseDef]
    weather: WeatherConfig

    @model_validator(mode="after")
    def _cover_day(self) -> "EnvironmentConfig":
        # Các pha phải phủ kín 0–24h liên tục
        spans = sorted((p.start_hour, p.end_hour) for p in self.phases)
        cursor = 0.0
        for start, end in spans:
            if start != cursor or end <= start:
                raise ValueError("phases phải phủ kín 0–24 giờ, không chồng/hở")
            cursor = end
        if cursor != 24:
            raise ValueError("phases phải kết thúc ở 24 giờ")
        return self


# ---------- fish.json ----------
Rarity = Literal["common", "rare", "legendary"]


class FishingRules(BaseModel):
    reach_px: float = Field(gt=0)
    min_reel_seconds: float = Field(ge=0)
    max_reel_seconds: float = Field(gt=0)
    weather_bonus: float = Field(ge=1)


class RarityDef(BaseModel):
    name: str
    weight: float = Field(gt=0)
    color: str


class MinigameParams(BaseModel):
    fish_speed: float = Field(gt=0)
    progress_gain: float = Field(gt=0)
    progress_loss: float = Field(gt=0)


class MinigamePhysics(BaseModel):
    """Vật lý minigame câu cá (client dùng để mô phỏng; server chỉ kiểm tra thời gian)."""

    rise_accel: float = Field(gt=0)
    fall_accel: float = Field(gt=0)
    max_speed: float = Field(gt=0)
    start_progress: float = Field(gt=0, lt=1)
    # Không giữ liên tục quá lâu thì "dây chùng": cá trong vùng xanh cũng không tính tiến độ (chống ngồi im vẫn thắng)
    slack_seconds: float = Field(gt=0)


class FishingLocation(BaseModel):
    name: str
    tiles: list[str] = Field(min_length=1)
    minigame: MinigameParams


class RodDef(BaseModel):
    level: int = Field(ge=1)
    name: str
    price: int = Field(ge=0)
    required_fishing_level: int = Field(ge=1)
    bite_seconds: tuple[float, float]
    zone_size: float = Field(gt=0, lt=1)
    rarity_bonus: dict[Rarity, float]


class FishDef(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]+$")
    name: str
    rarity: Rarity
    locations: list[str] = Field(min_length=1)
    hours: list[tuple[float, float]] = Field(min_length=1)
    weather: list[Literal["sunny", "rain"]]
    price: int = Field(ge=0)
    exp: int = Field(ge=0)
    size: tuple[float, float]
    min_rod_level: int = Field(ge=1)
    color: str


class FishConfig(BaseModel):
    config: FishingRules
    minigame_physics: MinigamePhysics
    rarities: dict[Rarity, RarityDef]
    locations: dict[str, FishingLocation]
    rods: list[RodDef] = Field(min_length=1)
    fish: list[FishDef] = Field(min_length=1)

    @model_validator(mode="after")
    def _check(self) -> "FishConfig":
        levels = [r.level for r in self.rods]
        if levels != list(range(1, len(levels) + 1)):
            raise ValueError("rods phải có level liên tục từ 1")
        ids = [f.id for f in self.fish]
        if len(set(ids)) != len(ids):
            raise ValueError("Trùng id cá")
        for f in self.fish:
            for loc in f.locations:
                if loc not in self.locations:
                    raise ValueError(f"Cá {f.id}: địa điểm '{loc}' chưa định nghĩa")
            for start, end in f.hours:
                if not (0 <= start <= 24 and 0 <= end <= 24):
                    raise ValueError(f"Cá {f.id}: giờ không hợp lệ")
            if f.min_rod_level > len(self.rods):
                raise ValueError(f"Cá {f.id}: min_rod_level vượt số cấp cần câu")
        return self

    def rod(self, level: int) -> RodDef:
        return self.rods[max(1, min(level, len(self.rods))) - 1]

    def fish_by_id(self) -> dict[str, FishDef]:
        return {f.id: f for f in self.fish}


# ---------- crops.json ----------
class FarmingRules(BaseModel):
    reach_px: float = Field(gt=0)
    wet_duration_minutes: float = Field(gt=0)
    dry_growth_rate: float = Field(ge=0, le=1)
    wither_after_minutes: float = Field(gt=0)


class CropDef(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]+$")
    name: str
    seed_price: int = Field(ge=0)
    sell_price: int = Field(ge=0)
    grow_minutes: float = Field(gt=0)
    stages: list[str] = Field(min_length=2)
    yield_: tuple[int, int] = Field(alias="yield")
    exp: int = Field(ge=0)
    min_farming_level: int = Field(ge=1)
    shape: Literal["root", "grain", "flower", "bush", "pumpkin"]
    leaf: str
    produce: str


class CropsConfig(BaseModel):
    config: FarmingRules
    crops: list[CropDef] = Field(min_length=1)

    def crop_by_id(self) -> dict[str, CropDef]:
        return {c.id: c for c in self.crops}


# ---------- shops.json ----------
class ShopDef(BaseModel):
    id: str
    name: str
    building: str
    sells_seeds: bool
    buys_categories: list[Literal["fish", "crop"]]
    sells_rods: bool
    sells_furniture: bool = False


class ShopsConfig(BaseModel):
    interact_reach_px: float = Field(gt=0)
    shops: list[ShopDef]


# ---------- furniture.json ----------
FurnitureRarity = Literal["common", "rare", "epic", "legendary"]
Placement = Literal["floor", "rug", "wall", "tabletop", "garden"]


class NamedColor(BaseModel):
    name: str
    color: str


class FurnitureDef(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]+$")
    name: str
    category: str
    style: str
    rarity: FurnitureRarity
    price: int = Field(ge=0)
    size: tuple[int, int]
    placement: Placement
    surface: bool
    rotatable: bool
    interact: Literal["sit", "sleep"] | None
    light: bool
    shape: str
    color: str
    accent: str
    min_level: int = Field(ge=1)

    @model_validator(mode="after")
    def _check(self) -> "FurnitureDef":
        w, h = self.size
        if not (1 <= w <= 6 and 1 <= h <= 6):
            raise ValueError(f"{self.id}: kích thước phải trong 1..6")
        if self.placement in ("wall", "tabletop", "garden") and self.rotatable:
            raise ValueError(f"{self.id}: đồ treo tường/để bàn/sân vườn không được xoay")
        if self.placement in ("tabletop", "garden") and self.size != (1, 1):
            raise ValueError(f"{self.id}: đồ để bàn/sân vườn phải có kích thước 1x1")
        if self.surface and self.placement != "floor":
            raise ValueError(f"{self.id}: chỉ đồ đặt sàn mới có mặt để đồ (surface)")
        return self


class FurnitureConfig(BaseModel):
    categories: dict[str, str]
    styles: dict[str, str]
    rarities: dict[FurnitureRarity, NamedColor]
    max_storage_per_item: int = Field(ge=1)
    items: list[FurnitureDef] = Field(min_length=1)

    @model_validator(mode="after")
    def _check(self) -> "FurnitureConfig":
        ids = [i.id for i in self.items]
        if len(set(ids)) != len(ids):
            raise ValueError("Trùng id nội thất")
        for i in self.items:
            if i.category not in self.categories:
                raise ValueError(f"{i.id}: danh mục '{i.category}' chưa định nghĩa")
            if i.style not in self.styles:
                raise ValueError(f"{i.id}: phong cách '{i.style}' chưa định nghĩa")
        return self

    def by_id(self) -> dict[str, FurnitureDef]:
        return {i.id: i for i in self.items}


# ---------- housing.json ----------
class HousingRules(BaseModel):
    max_houses_per_player: int = Field(ge=1)
    starting_template: str  # nhà tặng sẵn trên đảo riêng cho mọi người chơi
    upgrade_refund_ratio: float = Field(ge=0, le=1)
    lot_reach_px: float = Field(gt=0)
    door_reach_px: float = Field(gt=0)
    wall_rows: int = Field(ge=1, le=4)
    max_ops_per_save: int = Field(ge=1)
    sign_max_length: int = Field(ge=1, le=40)
    guestbook_max_length: int = Field(ge=1, le=500)
    guestbook_page_size: int = Field(ge=1, le=100)
    layout_slots: int = Field(ge=1, le=10)


class HouseTemplate(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]+$")
    name: str
    tier: int = Field(ge=1)
    price: int = Field(ge=0)
    required_level: int = Field(ge=1)
    room: tuple[int, int]
    floors: int = Field(ge=1, le=3)
    furniture_limit: int = Field(ge=1)
    garden_slots: int = Field(ge=0, le=8)
    style: str
    description: str

    @model_validator(mode="after")
    def _room(self) -> "HouseTemplate":
        w, h = self.room
        if not (4 <= w <= 24 and 4 <= h <= 24):
            raise ValueError(f"{self.id}: kích thước phòng phải trong 4..24")
        return self


class HexOption(BaseModel):
    hex: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    name: str


class StyleOption(BaseModel):
    id: str
    name: str
    color: str | None = None
    pattern: str | None = None
    accent: str | None = None


class LightingOption(BaseModel):
    id: str
    name: str
    tint: str
    alpha: float = Field(ge=0, le=1)


class HouseDefaults(BaseModel):
    wall_color: str
    roof_color: str
    fence_style: str
    mailbox_style: str
    floor_style: str
    wallpaper: str
    lighting: str
    access: Literal["private", "friends", "public"]


class BeautyConfig(BaseModel):
    rarity_points: dict[FurnitureRarity, float]
    duplicate_decay: float = Field(gt=0, le=1)
    category_bonus: float
    style_bonus: float
    harmony_ratio: float = Field(gt=0, le=1)
    harmony_bonus: float
    custom_floor_bonus: float
    custom_wallpaper_bonus: float
    garden_item_bonus: float
    exterior_custom_bonus: float
    template_tier_bonus: float


class HousingConfig(BaseModel):
    rules: HousingRules
    templates: list[HouseTemplate] = Field(min_length=1)
    defaults: HouseDefaults
    wall_colors: list[HexOption]
    roof_colors: list[HexOption]
    fence_styles: list[StyleOption]
    mailbox_styles: list[StyleOption]
    floor_styles: list[StyleOption]
    wallpapers: list[StyleOption]
    lighting: list[LightingOption]
    lights_off_alpha: float = Field(ge=0, le=1)
    access_levels: list[StyleOption]
    beauty: BeautyConfig

    @model_validator(mode="after")
    def _defaults_exist(self) -> "HousingConfig":
        d = self.defaults
        checks = [
            (d.wall_color.lower(), {c.hex.lower() for c in self.wall_colors}, "wall_color"),
            (d.roof_color.lower(), {c.hex.lower() for c in self.roof_colors}, "roof_color"),
            (d.fence_style, {s.id for s in self.fence_styles}, "fence_style"),
            (d.mailbox_style, {s.id for s in self.mailbox_styles}, "mailbox_style"),
            (d.floor_style, {s.id for s in self.floor_styles}, "floor_style"),
            (d.wallpaper, {s.id for s in self.wallpapers}, "wallpaper"),
            (d.lighting, {s.id for s in self.lighting}, "lighting"),
        ]
        for value, allowed, name in checks:
            if value not in allowed:
                raise ValueError(f"defaults.{name} = '{value}' không có trong danh sách lựa chọn")
        tiers = [t.tier for t in self.templates]
        if len(set(tiers)) != len(tiers):
            raise ValueError("Các mẫu nhà phải có tier khác nhau")
        return self

    def template(self, template_id: str) -> HouseTemplate | None:
        return next((t for t in self.templates if t.id == template_id), None)


# ---------- realtime.json ----------
class WebSocketConfig(BaseModel):
    auth_timeout_seconds: float = Field(gt=0)
    tick_hz: float = Field(gt=0, le=60)
    interest_radius_px: float = Field(gt=0)
    max_move_hz: float = Field(gt=0)
    max_message_bytes: int = Field(ge=128)
    max_messages_per_second: float = Field(gt=0)
    db_flush_seconds: float = Field(gt=0)
    idle_timeout_seconds: float = Field(gt=0)
    client_send_hz: float = Field(gt=0)
    interpolation_delay_ms: int = Field(ge=0)
    violation_window_seconds: float = Field(gt=0)
    violation_kick_threshold: int = Field(ge=1)
    max_connections_per_ip: int = Field(default=8, ge=1)


class ChatConfig(BaseModel):
    max_length: int = Field(ge=1, le=500)
    rate_capacity: int = Field(ge=1)
    rate_refill_per_second: float = Field(gt=0)
    history_size: int = Field(ge=0)
    bubble_seconds: float = Field(gt=0)
    replacement: str
    banned_words: list[str]
    # Chat chỉ được tính vào nhiệm vụ/thành tựu tối đa 1 lần mỗi khoảng này (chống spam cày thưởng)
    count_every_seconds: float = Field(default=20, ge=0)


class LeaderboardKind(BaseModel):
    name: str
    unit: str


class LeaderboardConfig(BaseModel):
    cache_seconds: float = Field(gt=0)
    size: int = Field(ge=1, le=100)
    kinds: dict[Literal["coins", "level", "fishing", "farming", "beauty"], LeaderboardKind]


class RealtimeConfig(BaseModel):
    websocket: WebSocketConfig
    chat: ChatConfig
    leaderboard: LeaderboardConfig
    online_cache_seconds: float = Field(gt=0)


# ---------- npcs.json ----------
class NpcDef(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]+$")
    name: str
    title: str
    hair: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    shirt: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    speed_px_per_sec: float = Field(gt=0)
    path: list[tuple[int, int]] = Field(min_length=2)
    greetings: list[str] = Field(min_length=1)


class NpcConfig(BaseModel):
    interact_reach_px: float = Field(gt=0)
    server_reach_slack_px: float = Field(ge=0)
    npcs: list[NpcDef] = Field(min_length=1)

    def by_id(self) -> dict[str, NpcDef]:
        return {n.id: n for n in self.npcs}


# ---------- quests.json / achievements.json ----------
class Reward(BaseModel):
    coins: int = Field(default=0, ge=0)
    exp: int = Field(default=0, ge=0)
    items: dict[str, int] = Field(default_factory=dict)


class QuestDef(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]+$")
    npc: str
    title: str
    event: str
    count: int = Field(ge=1)
    filter: dict[str, list[str]] = Field(default_factory=dict)
    reward: Reward


class QuestSettings(BaseModel):
    reset_hour: int = Field(ge=0, le=23)
    per_npc_per_day: int = Field(ge=1)


class QuestsConfig(BaseModel):
    settings: QuestSettings
    events: dict[str, str]
    quests: list[QuestDef] = Field(min_length=1)

    @model_validator(mode="after")
    def _check(self) -> "QuestsConfig":
        ids = [q.id for q in self.quests]
        if len(set(ids)) != len(ids):
            raise ValueError("Trùng id nhiệm vụ")
        for q in self.quests:
            if q.event not in self.events:
                raise ValueError(f"Nhiệm vụ {q.id}: sự kiện '{q.event}' chưa khai báo")
        return self

    def by_id(self) -> dict[str, QuestDef]:
        return {q.id: q for q in self.quests}


class AchievementDef(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9_]+$")
    name: str
    description: str
    icon: str
    stat: str
    threshold: int = Field(ge=1)
    reward: Reward


class AchievementsConfig(BaseModel):
    achievements: list[AchievementDef] = Field(min_length=1)


# ---------- world.json (sảnh chính) + home_island.json (đảo riêng) ----------
HUB_MAP = "hub"
HOME_MAP = "home"


class IslandsConfig(BaseModel):
    """Luật đi thuyền và ngắm đảo (home_island.json → rules)."""
    dock_reach_px: float = Field(default=56, gt=0)
    view_reach_px: float = Field(default=120, gt=0)

class TileDef(BaseModel):
    name: str
    walkable: bool
    color: str


class Point(BaseModel):
    x: float
    y: float


class DockDef(BaseModel):
    """Bến thuyền: đứng trong tầm của hình chữ nhật này thì đi được sang bản đồ "to"."""
    id: str
    x: int
    y: int
    w: int = Field(gt=0)
    h: int = Field(gt=0)
    to: str
    label: str


class LotDef(BaseModel):
    x: int
    y: int
    w: int = Field(ge=3)
    h: int = Field(ge=3)


class WorldConfig(BaseModel):
    map_id: str
    name: str
    tile_size: int = Field(gt=0)
    width: int = Field(gt=0)
    height: int = Field(gt=0)
    spawn: Point
    # Điểm đặt chân khi đi thuyền tới bản đồ này
    arrival: Point
    tiles: dict[str, TileDef]
    zones: list[dict[str, Any]]
    buildings: list[dict[str, Any]] = Field(default_factory=list)
    fountain: dict[str, Any] | None = None
    house_lots: list[dict[str, Any]] = Field(default_factory=list)
    # Lô nhà riêng (chỉ có trên đảo nhà): 2 hàng trên là thân nhà, phần còn lại là vườn
    home_lot: LotDef | None = None
    docks: list[DockDef] = Field(default_factory=list)
    rows: list[str]

    @model_validator(mode="after")
    def _check_grid(self) -> "WorldConfig":
        if len(self.rows) != self.height:
            raise ValueError(f"Số hàng bản đồ ({len(self.rows)}) khác height ({self.height})")
        for i, row in enumerate(self.rows):
            if len(row) != self.width:
                raise ValueError(f"Hàng {i} dài {len(row)}, cần {self.width}")
            unknown = set(row) - set(self.tiles)
            if unknown:
                raise ValueError(f"Hàng {i} có ký tự ô chưa định nghĩa: {unknown}")
        return self

    @property
    def pixel_width(self) -> int:
        return self.width * self.tile_size

    @property
    def pixel_height(self) -> int:
        return self.height * self.tile_size

    def tile_char(self, tx: int, ty: int) -> str | None:
        if 0 <= tx < self.width and 0 <= ty < self.height:
            return self.rows[ty][tx]
        return None

    def tile_at(self, x: float, y: float) -> str | None:
        """Ký tự ô tại tọa độ pixel, hoặc None nếu ra ngoài bản đồ."""
        if x < 0 or y < 0:
            return None
        return self.tile_char(int(x // self.tile_size), int(y // self.tile_size))

    def is_walkable(self, x: float, y: float) -> bool:
        tile = self.tile_at(x, y)
        return tile is not None and self.tiles[tile].walkable

    def tile_center(self, tx: int, ty: int) -> tuple[float, float]:
        s = self.tile_size
        return tx * s + s / 2, ty * s + s / 2

    def zone_at(self, x: float, y: float) -> dict[str, Any] | None:
        tx, ty = x / self.tile_size, y / self.tile_size
        for z in self.zones:
            if z["x"] <= tx < z["x"] + z["w"] and z["y"] <= ty < z["y"] + z["h"]:
                return z
        return None

    def home_door(self) -> tuple[float, float]:
        """Cửa nhà riêng: giữa cạnh dưới thân nhà (2 hàng ô trên cùng của lô)."""
        lot = self.home_lot
        if lot is None:
            raise ValueError("Bản đồ này không có lô nhà riêng")
        s = self.tile_size
        return (lot.x + lot.w / 2) * s, (lot.y + 2) * s

    def building_door(self, name: str) -> tuple[float, float] | None:
        """Tọa độ cửa (giữa cạnh dưới) của tòa nhà theo tên."""
        for b in self.buildings:
            if b["name"] == name:
                s = self.tile_size
                return (b["x"] + b["w"] / 2) * s, (b["y"] + b["h"]) * s
        return None


# ---------- Danh mục vật phẩm (dựng từ fish.json + crops.json) ----------
class ItemDef(BaseModel):
    code: str
    name: str
    category: Literal["fish", "crop", "seed"]
    ref_id: str
    sell_price: int
    buy_price: int | None
    color: str


def _build_items(fish: FishConfig, crops: CropsConfig) -> dict[str, ItemDef]:
    items: dict[str, ItemDef] = {}
    for f in fish.fish:
        items[f"fish_{f.id}"] = ItemDef(code=f"fish_{f.id}", name=f.name, category="fish", ref_id=f.id,
                                        sell_price=f.price, buy_price=None, color=f.color)
    for c in crops.crops:
        items[f"crop_{c.id}"] = ItemDef(code=f"crop_{c.id}", name=c.name, category="crop", ref_id=c.id,
                                        sell_price=c.sell_price, buy_price=None, color=c.produce)
        items[f"seed_{c.id}"] = ItemDef(code=f"seed_{c.id}", name=f"Hạt {c.name.lower()}", category="seed",
                                        ref_id=c.id, sell_price=0, buy_price=c.seed_price, color=c.leaf)
    return items


_FILES = (
    "character", "actions", "leveling", "world", "home_island", "environment", "skills", "fish", "crops", "shops",
    "furniture", "housing", "realtime", "npcs", "quests", "achievements",
)


class GameData:
    """Gói toàn bộ số liệu game đã được kiểm tra."""

    def __init__(self, data_dir: Path) -> None:
        self.data_dir = data_dir
        raw: dict[str, Any] = {}
        hasher = hashlib.sha256()
        for name in _FILES:
            path = data_dir / f"{name}.json"
            try:
                content = path.read_bytes()
                raw[name] = json.loads(content.decode("utf-8"))
            except FileNotFoundError as exc:
                raise GameDataError(f"Không tìm thấy file số liệu: {path}") from exc
            except json.JSONDecodeError as exc:
                raise GameDataError(f"File {path.name} không phải JSON hợp lệ: {exc}") from exc
            hasher.update(content)
        try:
            self.character = CharacterConfig.model_validate(raw["character"])
            self.actions = ActionsConfig.model_validate(raw["actions"])
            self.leveling = LevelingConfig.model_validate(raw["leveling"])
            # world.json = Sảnh chính (dùng chung, gặp gỡ, mua bán); home_island.json = khuôn đảo riêng của mỗi người
            self.world = WorldConfig.model_validate(raw["world"])
            self.home = WorldConfig.model_validate(raw["home_island"])
            self.islands = IslandsConfig.model_validate(raw["home_island"].get("rules", {}))
            self.environment = EnvironmentConfig.model_validate(raw["environment"])
            self.skills = SkillsConfig.model_validate(raw["skills"])
            self.fish = FishConfig.model_validate(raw["fish"])
            self.crops = CropsConfig.model_validate(raw["crops"])
            self.shops = ShopsConfig.model_validate(raw["shops"])
            self.furniture = FurnitureConfig.model_validate(raw["furniture"])
            self.housing = HousingConfig.model_validate(raw["housing"])
            self.realtime = RealtimeConfig.model_validate(raw["realtime"])
            self.npcs = NpcConfig.model_validate(raw["npcs"])
            self.quests = QuestsConfig.model_validate(raw["quests"])
            self.achievements = AchievementsConfig.model_validate(raw["achievements"])
        except ValidationError as exc:
            raise GameDataError(f"Số liệu trong data/ không hợp lệ:\n{exc}") from exc

        self.items = _build_items(self.fish, self.crops)
        self.maps: dict[str, WorldConfig] = {self.world.map_id: self.world, self.home.map_id: self.home}
        self._cross_check()
        self.raw = raw
        self.version = hasher.hexdigest()[:12]

    def map(self, map_id: str) -> WorldConfig | None:
        return self.maps.get(map_id)

    def _cross_check(self) -> None:
        """Kiểm tra tham chiếu chéo giữa các file."""
        if self.world.map_id != HUB_MAP or self.home.map_id != HOME_MAP:
            raise GameDataError(f"map_id phải là '{HUB_MAP}' (world.json) và '{HOME_MAP}' (home_island.json)")
        for m in self.maps.values():
            for label, p in (("spawn", m.spawn), ("arrival", m.arrival)):
                if not m.is_walkable(p.x, p.y):
                    raise GameDataError(f"{m.map_id}: điểm {label} nằm trên ô không đi được")
            if not m.docks:
                raise GameDataError(f"{m.map_id}: cần ít nhất một bến thuyền (docks)")
            for d in m.docks:
                if d.to not in self.maps or d.to == m.map_id:
                    raise GameDataError(f"{m.map_id}: bến {d.id} đi tới bản đồ không hợp lệ '{d.to}'")
        if self.home.home_lot is None:
            raise GameDataError("home_island.json thiếu home_lot (lô nhà riêng)")
        if self.housing.rules.starting_template not in {t.id for t in self.housing.templates}:
            raise GameDataError("housing.rules.starting_template không có trong templates")
        for code in self.character.starting_items:
            if code not in self.items:
                raise GameDataError(f"starting_items có vật phẩm không tồn tại: {code}")
        if self.character.starting_rod_level > len(self.fish.rods):
            raise GameDataError("starting_rod_level vượt số cấp cần câu")
        for shop in self.shops.shops:
            if self.world.building_door(shop.building) is None:
                raise GameDataError(f"Cửa hàng {shop.id}: không có tòa nhà '{shop.building}' trong world.json")
        for loc_id, loc in self.fish.locations.items():
            for t in loc.tiles:
                if t not in self.world.tiles:
                    raise GameDataError(f"Địa điểm câu {loc_id}: ô '{t}' không có trong world.json")
        if not any("F" in row for row in self.home.rows):
            raise GameDataError("home_island.json chưa có ô ruộng 'F'")
        # NPC chỉ đi trên ô đi được (lấy mẫu dọc từng đoạn đường)
        s = self.world.tile_size
        for npc in self.npcs.npcs:
            pts = [*npc.path, npc.path[0]]
            for (ax, ay), (bx, by) in zip(pts, pts[1:]):
                steps = max(abs(bx - ax), abs(by - ay)) * 4 or 1
                for i in range(steps + 1):
                    x = (ax + (bx - ax) * i / steps) * s + s / 2
                    y = (ay + (by - ay) * i / steps) * s + s / 2
                    if not self.world.is_walkable(x, y):
                        raise GameDataError(f"NPC {npc.id}: đường đi đi qua ô không đi được gần ({x:.0f}, {y:.0f})")
        npc_ids = set(self.npcs.by_id())
        for q in self.quests.quests:
            if q.npc not in npc_ids:
                raise GameDataError(f"Nhiệm vụ {q.id}: NPC '{q.npc}' không tồn tại")
            for code in q.reward.items:
                if code not in self.items:
                    raise GameDataError(f"Nhiệm vụ {q.id}: phần thưởng có vật phẩm không tồn tại {code}")

    def public_payload(self) -> dict[str, Any]:
        """Số liệu client cần để hiển thị (không chứa tham số kiểm tra gian lận của server)."""
        movement = self.actions.movement
        return {
            "version": self.version,
            "character": self.raw["character"],
            "movement": {
                "speed_px_per_sec": movement.speed_px_per_sec,
                "autosave_interval_seconds": movement.autosave_interval_seconds,
                "autosave_min_distance_px": movement.autosave_min_distance_px,
            },
            "leveling": self.raw["leveling"],
            "skills": self.raw["skills"],
            "world": self.raw["world"],
            "home": self.raw["home_island"],
            "environment": {"phases": self.raw["environment"]["phases"]},
            "fish": {
                "reach_px": self.fish.config.reach_px,
                "rarities": self.raw["fish"]["rarities"],
                "locations": {k: {"name": v.name, "tiles": v.tiles} for k, v in self.fish.locations.items()},
                "rods": self.raw["fish"]["rods"],
                "fish": self.raw["fish"]["fish"],
            },
            "crops": self.raw["crops"],
            "shops": self.raw["shops"],
            "furniture": self.raw["furniture"],
            "housing": self.raw["housing"],
            "npcs": self.raw["npcs"],
            "quests": {"events": self.raw["quests"]["events"]},
            "achievements": self.raw["achievements"],
            "realtime": {
                "client_send_hz": self.realtime.websocket.client_send_hz,
                "interpolation_delay_ms": self.realtime.websocket.interpolation_delay_ms,
                "interest_radius_px": self.realtime.websocket.interest_radius_px,
                "chat": {
                    "max_length": self.realtime.chat.max_length,
                    "bubble_seconds": self.realtime.chat.bubble_seconds,
                    "history_size": self.realtime.chat.history_size,
                },
                "leaderboard": self.raw["realtime"]["leaderboard"]["kinds"],
            },
            "items": {code: item.model_dump() for code, item in self.items.items()},
        }


_lock = threading.Lock()
_instance: GameData | None = None


def get_game_data() -> GameData:
    """Trả về GameData dùng chung (nạp lười, an toàn đa luồng)."""
    global _instance
    if _instance is None:
        with _lock:
            if _instance is None:
                _instance = GameData(get_settings().data_dir)
    return _instance


def reload_game_data() -> GameData:
    """Nạp lại số liệu từ đĩa (dùng cho admin/test)."""
    global _instance
    with _lock:
        _instance = GameData(get_settings().data_dir)
    return _instance
