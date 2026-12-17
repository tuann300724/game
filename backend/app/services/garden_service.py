"""Khu vườn ở đảo nhà: quầy nhập hàng theo đợt, mở thêm luống, dụng cụ và đột biến của cây.

Đột biến tính theo mốc thời gian như cây lớn, nên xảy ra cả khi người chơi offline. Client không bao giờ
gửi hay đoán được kết quả: mỗi cây có một số ngẫu nhiên riêng (FarmPlot.roll) chỉ server biết.
"""
from __future__ import annotations

import hashlib
import hmac
import math
import random
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Character, FarmPlot, GardenDevice, GardenPurchase, User
from app.services import character_service, clock
from app.services.environment import WeatherTimeline
from app.services.errors import GameError
from app.services.game_data import HOME_MAP, CropDef, get_game_data
from app.services.garden_config import GEAR, SEP, GardenConfig, GearDef
from app.services.interaction import begin_action
from app.services.inventory_service import add_item, change_coins, lock_character, remove_item
from app.services.progress_service import record
from app.services.progression import get_skills

rng: random.Random = random.SystemRandom()
MAX_BUY = 99


def _cfg() -> GardenConfig:
    return get_game_data().garden


def _unit(*parts: object) -> float:
    """Số 0..1 cố định theo các tham số, không đoán trước được từ bên ngoài."""
    key = "|".join(map(str, parts)).encode()
    return int.from_bytes(hmac.new(get_settings().secret_key.encode(), key, hashlib.sha256).digest()[:8], "big") / 2**64


# ---------------- Đột biến ----------------
def new_plant(plot: FarmPlot, now: datetime) -> None:
    """Cây vừa gieo, hoặc vừa hái xong và bắt đầu lứa mới: bốc lại màu, xóa đột biến thời tiết cũ."""
    plot.roll, plot.ripe_minutes = rng.randrange(1, 2**31), 0
    plot.mutated_at, plot.weather_mut, plot.color = now, None, None
    rules = _cfg().mutations
    if not rules.enabled:
        return
    pick = rng.random()
    for m in sorted(rules.colors, key=lambda c: c.chance):  # loại hiếm xét trước
        if pick < m.chance:
            plot.color = m.id
            return
        pick -= m.chance


def apply_weather(plot: FarmPlot, until: datetime, timeline: WeatherTimeline) -> None:
    """Xét đột biến thời tiết từ lần trước tới `until`. Mỗi khung giờ có một thời điểm ngẫu nhiên riêng cho từng cây."""
    rules = _cfg().mutations
    start = plot.mutated_at
    if not rules.enabled or start is None or until <= start:
        return
    plot.mutated_at = until
    start = max(start, until - timedelta(hours=rules.lookback_hours))
    ids = rules.by_id()
    for slot in range(timeline.slot_index(start), timeline.slot_index(until) + 1):
        moment = timeline.slot_start(slot) + timeline.slot * _unit("when", plot.roll, slot)
        if not start < moment <= until:
            continue
        variant = timeline.variant_at(moment).id
        luck = plot.luck_mult if plot.luck_until and plot.luck_until > moment else 1
        for m in rules.weather:
            # Đột biến mạnh hơn thì thay cái cũ, yếu hơn thì giữ nguyên
            if variant in m.weather and _unit(m.id, plot.roll, slot) < m.chance * luck \
                    and (plot.weather_mut is None or m.mult > ids[plot.weather_mut].mult):
                plot.weather_mut = m.id
        special = rules.rainbow_weather
        if variant in special.weather and _unit("color", plot.roll, slot) < special.chance * luck:
            plot.color = special.color


def color_shown(plot: FarmPlot, grow_minutes: float) -> bool:
    """Màu chỉ lộ ra khi cây lớn được nửa chặng."""
    return plot.growth_minutes >= grow_minutes / 2


def crop_code(plot: FarmPlot) -> str:
    """Mã vật phẩm khi hái cây này, vd. crop_tomato__gold__dewy__giant."""
    crop = get_game_data().crops.crop_by_id()[plot.crop_id or ""]
    size = _cfg().size.tier(scale_of(plot, crop))
    return f"crop_{crop.id}{_cfg().mutations.suffix(plot.color, plot.weather_mut)}{SEP + size.id if size else ''}"


# ---------------- Trái to dần ----------------
def scale_of_limit(plot: FarmPlot) -> float:
    """Giới hạn riêng của từng cây, server chốt từ lúc gieo."""
    lo, hi = _cfg().size.max_scale
    return lo + (hi - lo) * _unit("size", plot.roll, plot.id)


def scale_of(plot: FarmPlot, crop: CropDef) -> float:
    """Trái to gấp mấy lần lúc vừa chín; tới giới hạn thì dừng."""
    return 1 + (scale_of_limit(plot) - 1) * min(1.0, plot.ripe_minutes / _cfg().size.full_minutes(crop.grow_minutes))


def size_view(plot: FarmPlot, crop: CropDef) -> dict[str, Any]:
    """Cỡ hiện tại để vẽ, và còn bao lâu nữa thì lên bậc giá tiếp theo (None: hết cỡ)."""
    rules, scale = _cfg().size, scale_of(plot, crop)
    tier = rules.tier(scale)
    after = next((t for t in rules.tiers if t.from_ > scale + 1e-9), None)
    full, limit = rules.full_minutes(crop.grow_minutes), scale_of_limit(plot)
    wait = None if after is None else math.ceil((after.from_ - 1) / (limit - 1) * full - plot.ripe_minutes)
    return {"scale": round(scale, 3), "size": tier.id if tier else None, "next_size": after.id if after else None, "next_size_minutes": wait}


def weather_speed(timeline: WeatherTimeline, t: datetime) -> float:
    variant_at = getattr(timeline, "variant_at", None)  # thời tiết giả trong test có thể không có kiểu cụ thể
    return _cfg().weather_growth.get(variant_at(t).id, 1.0) if variant_at else 1.0


# ---------------- Luống đất ----------------
def require_open(character: Character, tx: int, ty: int) -> None:
    bed = _cfg().bed_at(tx, ty)
    if bed is not None and bed >= character.garden_beds:
        raise GameError("BED_LOCKED", f"{_cfg().beds[bed].name} chưa mở. Mua thêm đất rồi trồng nhé.", 409)


def expand(db: Session, user: User, x: float, y: float) -> dict[str, Any]:
    """Mua luống kế tiếp. Đứng ở quầy hoặc ngay cạnh luống đó đều được."""
    ctx = begin_action(db, user, x, y, cooldown="shop", map_id=HOME_MAP)
    character, cfg = ctx.character, _cfg()
    lock_character(db, character.id)
    db.refresh(character, ["coins", "garden_beds"])
    if character.garden_beds >= len(cfg.beds):
        raise GameError("MAX_BEDS", "Vườn của bạn đã mở hết đất rồi.", 409)
    bed = cfg.beds[character.garden_beds]
    if get_skills(db, character.id)["farming"].level < bed.min_farming_level:
        raise GameError("SKILL_TOO_LOW", f"Cần Trồng cây & hoa cấp {bed.min_farming_level} để mở {bed.name.lower()}.", 409)
    change_coins(db, character, -bed.price, "garden_bed", ref=bed.id)
    character.garden_beds += 1
    db.commit()
    return {"message": f"Đã mở {bed.name.lower()}! Thêm {bed.to - bed.from_ + 1} ô đất để trồng.", "beds": character.garden_beds}


# ---------------- Quầy ----------------
def restock_index(now: datetime) -> int:
    return math.floor((now - get_game_data().environment.clock.epoch).total_seconds() / 60 / _cfg().restock_minutes)


def shelf_of(index: int) -> dict[str, int]:
    """Hàng của một đợt: {mã món: số lượng mỗi người mua được}. Ai cũng thấy cùng một đợt hàng."""
    cfg = _cfg()
    out: dict[str, int] = {}
    for code, entry in (*((f"seed_{s.crop}", s) for s in cfg.seeds), *((f"{GEAR}{g.id}", g) for g in cfg.gear)):
        if _unit("shelf", index, code) < entry.chance:
            lo, hi = entry.stock
            out[code] = lo + math.floor(_unit("stock", index, code) * (hi - lo + 1))
    return out


def _bought(db: Session, character_id: int, index: int) -> dict[str, int]:
    rows = db.execute(select(GardenPurchase.item_code, GardenPurchase.quantity).where(
        GardenPurchase.character_id == character_id, GardenPurchase.restock == index))
    return {code: qty for code, qty in rows}


def _level_for(code: str) -> int:
    data = get_game_data()
    item = data.items[code]
    if item.category == "seed":
        return data.crops.crop_by_id()[item.ref_id].min_farming_level
    return data.garden.gear_by_id()[item.ref_id].min_farming_level


def shelf_view(db: Session, character: Character, now: datetime) -> dict[str, Any]:
    cfg, data, index = _cfg(), get_game_data(), restock_index(now)
    stock, bought = shelf_of(index), _bought(db, character.id, index)
    codes = [f"seed_{s.crop}" for s in cfg.seeds] + [f"{GEAR}{g.id}" for g in cfg.gear]
    ends = data.environment.clock.epoch + timedelta(minutes=cfg.restock_minutes * (index + 1))
    return {
        "restock_at": ends.isoformat() + "Z",
        "items": [{"code": c, "price": data.items[c].buy_price, "min_level": _level_for(c), "stock": stock.get(c, 0),
                   "left": max(0, stock.get(c, 0) - bought.get(c, 0))} for c in codes],
    }


def view(db: Session, user: User) -> dict[str, Any]:
    character = character_service.get_character(db, user)
    return {**shelf_view(db, character, clock.utcnow()), "beds": character.garden_beds}


def _at_stall(db: Session, user: User, x: float, y: float) -> tuple[Character, datetime]:
    ctx = begin_action(db, user, x, y, cooldown="shop", map_id=HOME_MAP)
    stall, size = _cfg().stall, get_game_data().home.tile_size
    if math.hypot(ctx.character.pos_x - (stall.x + 0.5) * size, ctx.character.pos_y - (stall.y + 1) * size) > stall.reach_px:
        raise GameError("NOT_NEAR_SHOP", f"Lại gần {stall.name} để giao dịch nhé.", 409)
    return ctx.character, ctx.now


def buy(db: Session, user: User, x: float, y: float, code: str, qty: int) -> dict[str, Any]:
    if not 1 <= qty <= MAX_BUY:
        raise GameError("INVALID_QUANTITY", f"Số lượng mỗi lần từ 1 đến {MAX_BUY}.", 422)
    character, now = _at_stall(db, user, x, y)
    lock_character(db, character.id)  # hai lần mua cùng lúc không vượt được số hàng còn lại
    db.refresh(character, ["coins"])
    index = restock_index(now)
    stock = shelf_of(index).get(code, 0)
    left = stock - _bought(db, character.id, index).get(code, 0)
    if left <= 0:
        raise GameError("OUT_OF_STOCK", "Món này hết hàng rồi, đợi đợt nhập sau nhé.", 409)
    if qty > left:
        raise GameError("OUT_OF_STOCK", f"Chỉ còn {left} món thôi.", 409, details={"left": left})
    item = get_game_data().items[code]
    if get_skills(db, character.id)["farming"].level < _level_for(code):
        raise GameError("SKILL_TOO_LOW", f"Cần Trồng cây & hoa cấp {_level_for(code)} để mua {item.name}.", 409)
    total = (item.buy_price or 0) * qty
    change_coins(db, character, -total, "garden_buy", ref=f"{code}x{qty}"[:64])
    quantity = add_item(db, character.id, code, qty)
    row = db.get(GardenPurchase, (character.id, code))
    if row is None:
        db.add(GardenPurchase(character_id=character.id, item_code=code, restock=index, quantity=qty))
    else:
        row.quantity = qty if row.restock != index else row.quantity + qty
        row.restock = index
    db.commit()
    return {"message": f"Đã mua {qty} {item.name}, hết {total} xu.", "inventory": [{"item_code": code, "quantity": quantity}],
            "garden": view(db, user)}


def sell(db: Session, user: User, x: float, y: float, items: dict[str, int]) -> dict[str, Any]:
    """Bán nông sản ngay ở vườn, cùng giá Tạp Hóa Làng. Thiếu món nào thì không bán gì cả."""
    data = get_game_data()
    if any(code not in data.items or data.items[code].category != "crop" for code in items):
        raise GameError("NOT_BUYING", f"{data.garden.stall.name} chỉ mua nông sản.", 409)
    character, _ = _at_stall(db, user, x, y)
    inventory, notices, total = [], [], 0
    for code, qty in items.items():
        item = data.items[code]
        inventory.append({"item_code": code, "quantity": remove_item(db, character.id, code, qty)})
        paid = item.sell_price * qty
        change_coins(db, character, paid, "garden_sell", ref=f"{code}x{qty}"[:64])
        notices += record(db, character.id, "item_sold", qty, tags={"category": "crop", "item": f"crop_{item.ref_id}"})
        total += paid
    notices += record(db, character.id, "coins_earned", total)
    db.commit()
    return {"message": f"Đã bán {sum(items.values())} nông sản, nhận {total} xu!", "inventory": inventory, "notifications": notices}


# ---------------- Dụng cụ ----------------
def devices(db: Session, character_id: int, now: datetime) -> list[GardenDevice]:
    return list(db.scalars(select(GardenDevice).where(GardenDevice.character_id == character_id, GardenDevice.expires_at > now)))


def devices_view(db: Session, character_id: int, now: datetime) -> list[dict[str, Any]]:
    return [{"tile_x": d.tile_x, "tile_y": d.tile_y, "gear": d.gear_id, "expires_at": d.expires_at.isoformat() + "Z"}
            for d in devices(db, character_id, now)]


def _cover(plot: FarmPlot, gear: GearDef, until: datetime, now: datetime) -> None:
    """Ghi tác dụng của dụng cụ đặt đất vào một ô. Hai cái chồng nhau thì lấy cái mạnh hơn."""
    if gear.kind == "water":
        plot.wet_until = max(plot.wet_until or now, until)
        if not plot.boost_until or plot.boost_until <= now or gear.mult >= plot.boost_mult:
            plot.boost_until, plot.boost_mult = until, gear.mult
    elif not plot.luck_until or plot.luck_until <= now or gear.mult >= plot.luck_mult:
        plot.luck_until, plot.luck_mult = until, gear.mult


def _covers(gear: GearDef, tx: int, ty: int, px: int, py: int) -> bool:
    return max(abs(tx - px), abs(ty - py)) <= gear.radius


def cover_new_plant(db: Session, plot: FarmPlot, now: datetime) -> None:
    """Cây gieo sau khi đã đặt vòi phun cũng được hưởng phần thời gian còn lại."""
    gears = _cfg().gear_by_id()
    plot.boost_until = plot.luck_until = None
    plot.boost_mult = plot.luck_mult = 1
    for d in devices(db, plot.character_id, now):
        gear = gears.get(d.gear_id)
        if gear and _covers(gear, d.tile_x, d.tile_y, plot.tile_x, plot.tile_y):
            _cover(plot, gear, d.expires_at, now)


def use_gear(db: Session, user: User, x: float, y: float, tx: int, ty: int, gear_id: str) -> dict[str, Any]:
    from app.services.farming_service import _plot, _require_reach, _settle_plot, plot_view

    cfg, data = _cfg(), get_game_data()
    gear = cfg.gear_by_id().get(gear_id)
    if gear is None:
        raise GameError("UNKNOWN_ITEM", "Dụng cụ không tồn tại.", 422)
    ctx = begin_action(db, user, x, y, cooldown="farm_action", map_id=HOME_MAP)
    character, now = ctx.character, ctx.now
    _require_reach(character, tx, ty)
    lock_character(db, character.id)
    timeline = WeatherTimeline(data.environment)
    plot = _plot(db, character.id, tx, ty, lock=True)
    if plot is not None:
        _settle_plot(plot, now, timeline)
    changed = [plot] if plot is not None else []

    if gear.placed:
        if any((d.tile_x, d.tile_y) == (tx, ty) for d in devices(db, character.id, now)):
            raise GameError("DEVICE_BUSY", "Ô này đang có dụng cụ chạy rồi.", 409)
        db.execute(delete(GardenDevice).where(GardenDevice.character_id == character.id, GardenDevice.expires_at <= now),
                   execution_options={"synchronize_session": False})
        until = now + timedelta(minutes=gear.minutes)
        db.add(GardenDevice(character_id=character.id, tile_x=tx, tile_y=ty, gear_id=gear.id, expires_at=until))
        rows = db.scalars(select(FarmPlot).where(
            FarmPlot.character_id == character.id, FarmPlot.tile_x.between(tx - gear.radius, tx + gear.radius),
            FarmPlot.tile_y.between(ty - gear.radius, ty + gear.radius)).with_for_update())
        changed = list(rows)
        for p in changed:
            _settle_plot(p, now, timeline)
            if p.state != "withered":
                _cover(p, gear, until, now)
        message = f"Đã đặt {gear.name}, chạy trong {gear.minutes // 60} giờ."
    else:
        crop = data.crops.crop_by_id().get(plot.crop_id) if plot is not None and plot.crop_id else None
        if plot is None or crop is None or plot.state != "planted":
            raise GameError("NOTHING_PLANTED", f"{gear.name} chỉ dùng được cho cây đang trồng.", 409)
        if gear.kind == "grow":
            if plot.growth_minutes >= crop.grow_minutes:
                raise GameError("ALREADY_RIPE", "Cây chín rồi, hái thôi!", 409)
            plot.growth_minutes = min(crop.grow_minutes, plot.growth_minutes + crop.grow_minutes * gear.skip)
            message = f"{crop.name} lớn vọt lên!"
        else:
            if plot.color and color_shown(plot, crop.grow_minutes):
                raise GameError("ALREADY_MUTATED", "Cây này có điều đặc biệt rồi, để dành bình xịt nhé.", 409)
            # Cây vốn đã mang màu mà chưa lộ: báo trúng luôn chứ không để phí bình xịt
            if plot.color is None and rng.random() < gear.gold_chance:
                plot.color = cfg.mutations.colors[0].id
            message = f"{crop.name} đã hóa {cfg.mutations.by_id()[plot.color].name}!" if plot.color else "Lớp nhũ vàng trôi mất, lần này chưa được rồi."
    left = remove_item(db, character.id, f"{GEAR}{gear.id}", 1)
    db.commit()
    raining = timeline.weather_at(now) == "rain"
    return {"message": message, "plots": [plot_view(p, now, raining) for p in changed], "devices": devices_view(db, character.id, now),
            "inventory": [{"item_code": f"{GEAR}{gear.id}", "quantity": left}]}
