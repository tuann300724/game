"""Giá theo mùa và tồn kho theo ngày của món trong data/shops.json → catalog."""
from __future__ import annotations

import hashlib
from datetime import datetime

from sqlalchemy import insert, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import ShopStock
from app.services.environment import game_clock, season_at
from app.services.errors import GameError
from app.services.game_data import CatalogEntry, SeasonDiscount, ShopDef, get_game_data


def item_name(code: str) -> str:
    data = get_game_data()
    thing = data.items.get(code) or data.wear.get(code) or data.gear_of(code)
    return thing.name if thing else code


def base_price(entry: CatalogEntry) -> int:
    if entry.price is not None:
        return entry.price
    data = get_game_data()
    gear = data.gear_of(entry.code)
    return gear.price if gear else data.items[entry.code].buy_price


def day_factor(shop: ShopDef, key: str, now: datetime) -> float:
    """Giá lên xuống theo ngày (1 ± price_swing), mỗi món một nhịp; mọi người chơi thấy như nhau."""
    if not shop.price_swing:
        return 1.0
    digest = hashlib.sha256(f"gia:{shop.id}:{_today(now)}:{key}".encode()).digest()
    return 1 + shop.price_swing * (int.from_bytes(digest[:4], "big") / 2**31 - 1)


def unit_price(shop: ShopDef, entry: CatalogEntry, now: datetime) -> tuple[int, SeasonDiscount | None]:
    """Giá hiện tại và chương trình giảm giá đang áp dụng (lấy mức giảm cao nhất, không cộng dồn)."""
    season = season_at(now, get_game_data().environment).id
    active = [d for d in shop.discounts if d.season == season and (entry.code in d.codes or entry.category in d.categories)]
    best = max(active, key=lambda d: d.percent, default=None)
    price = max(1, round(base_price(entry) * day_factor(shop, entry.code, now)))
    return (max(1, round(price * (100 - best.percent) / 100)), best) if best else (price, None)


def _today(now: datetime) -> int:
    return game_clock(now, get_game_data().environment).day


def on_shelf(shop: ShopDef, now: datetime) -> list[CatalogEntry]:
    """Món bày bán lúc này: đúng mùa (seasonal) và tới lượt hôm nay (daily_items). Mọi người chơi thấy như nhau."""
    data = get_game_data()
    entries = shop.catalog
    if shop.seasonal:
        season = season_at(now, data.environment).id
        entries = [e for e in entries if e.code not in data.wear or not data.wear[e.code].seasons or season in data.wear[e.code].seasons]
    if any(e.rotating for e in entries):
        fixed, pool = [e for e in entries if not e.rotating], [e for e in entries if e.rotating]
    else:
        fixed, pool = [], entries
    if shop.daily_items is None or len(pool) <= shop.daily_items:
        return entries
    day = _today(now)
    turn = sorted(pool, key=lambda e: hashlib.sha256(f"{shop.id}:{day}:{e.code}".encode()).digest())[:shop.daily_items]
    return [e for e in entries if e in fixed or e in turn]


# ---------- Thu mua ----------
def wanted_today(shop: ShopDef, now: datetime) -> list[str]:
    """Các loài nhà hàng cần hôm nay (trống nếu tiệm mua mọi loài)."""
    if shop.wanted is None:
        return []
    pool = [f.id for f in get_game_data().fish.fish if f.rarity in ("common", "rare")]
    day = _today(now)
    return sorted(pool, key=lambda i: hashlib.sha256(f"can:{shop.id}:{day}:{i}".encode()).digest())[:shop.wanted.species]


def buy_mult(shop: ShopDef, item_code: str, now: datetime) -> float:
    """Tiệm trả bao nhiêu lần giá gốc cho món này hôm nay."""
    data = get_game_data()
    item = data.items[item_code]
    if shop.wanted:
        return shop.wanted.mult
    mult = day_factor(shop, f"mua:{item.ref_id}", now) if shop.price_swing else 1.0
    if item.category == "fish" and shop.buy_mult:
        locations = data.fish.fish_by_id()[item.ref_id].locations
        mult *= max(shop.buy_mult.get(data.fish.locations[loc].water, 1.0) for loc in locations)
    return round(mult, 3)


def sold_today(db: Session, shop: ShopDef, now: datetime) -> dict[str, int]:
    rows = db.execute(select(ShopStock.item_code, ShopStock.sold).where(ShopStock.shop_id == shop.id, ShopStock.day == _today(now)))
    return {code: sold for code, sold in rows}


def remaining(entry: CatalogEntry, sold: dict[str, int]) -> int | None:
    return None if entry.daily_stock is None else max(0, entry.daily_stock - sold.get(entry.code, 0))


def take_stock(db: Session, shop: ShopDef, entry: CatalogEntry, qty: int, now: datetime) -> None:
    """Trừ kho trong transaction hiện tại. Điều kiện nằm trong câu UPDATE nên hai người không mua trùng món cuối."""
    if entry.daily_stock is None:
        return
    today = _today(now)
    key = (ShopStock.shop_id == shop.id, ShopStock.item_code == entry.code)
    opts = {"synchronize_session": False}
    db.flush()
    db.execute(update(ShopStock).where(*key, ShopStock.day != today).values(day=today, sold=0), execution_options=opts)
    if db.scalar(select(ShopStock.sold).where(*key)) is None:
        try:
            with db.begin_nested():
                db.execute(insert(ShopStock).values(shop_id=shop.id, item_code=entry.code, day=today, sold=0))
        except IntegrityError:
            pass  # người khác vừa tạo dòng này
    hit = db.execute(
        update(ShopStock).where(*key, ShopStock.sold + qty <= entry.daily_stock).values(sold=ShopStock.sold + qty),
        execution_options=opts,
    )
    if not hit.rowcount:
        raise GameError("OUT_OF_STOCK", f"{item_name(entry.code)} không còn đủ hàng hôm nay.", 409, details={"code": entry.code})
