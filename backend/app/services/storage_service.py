"""Kho đồ ở nhà: xem kho, chuyển đồ hai chiều, cất tất cả, giao hàng về kho, nâng cấp balo.

Ngăn kho đi theo món nội thất có `storage` (data/furniture.json); nhà lớn hơn thì mỗi ngăn chứa được nhiều hơn
(data/housing.json → storage_mult). Chỉ chủ nhà dùng được, và phải đang ở trong nhà mới chuyển đồ.
"""
from __future__ import annotations

import math
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Character, House, InventoryItem, PlacedFurniture, StorageContainer, StorageItem, User
from app.services.character_service import get_character
from app.services.errors import GameError
from app.services.game_data import HOME_MAP, HUB_MAP, get_game_data
from app.services.interaction import begin_action
from app.services.inventory_service import add_item, change_coins, contents_of, lock_character, remove_item, sort_key

Contents = dict[str, int]


# ---------- Ngăn kho ----------
def _items(db: Session, container_ids: list[int]) -> dict[int, dict[str, StorageItem]]:
    out: dict[int, dict[str, StorageItem]] = {cid: {} for cid in container_ids}
    rows = db.scalars(select(StorageItem).where(StorageItem.container_id.in_(container_ids))
                      .execution_options(populate_existing=True))
    for r in rows:
        out[r.container_id][r.item_code] = r
    return out


def sync_containers(db: Session, house_id: int) -> list[StorageContainer]:
    """Khớp ngăn kho với nội thất đang đặt (chưa commit).

    Món đã cất/bày lại thì ngăn kho chuyển sang món cùng loại chưa có ngăn; không còn món nào mà ngăn vẫn có đồ thì báo lỗi.
    """
    db.flush()
    defs = {f.id: f for f in get_game_data().furniture.items if f.storage}
    free = {p.id: p.furniture_id for p in db.scalars(
        select(PlacedFurniture).where(PlacedFurniture.house_id == house_id, PlacedFurniture.furniture_id.in_(defs))
        .order_by(PlacedFurniture.id))}
    containers = list(db.scalars(select(StorageContainer).where(StorageContainer.house_id == house_id)
                                 .order_by(StorageContainer.id).execution_options(populate_existing=True)))
    orphans = []
    for c in containers:
        if c.placed_id is None or free.pop(c.placed_id, None) is None:
            orphans.append(c)
    stored = _items(db, [c.id for c in orphans])
    for c in sorted(orphans, key=lambda c: not stored[c.id]):  # ngăn có đồ được xếp chỗ trước
        c.placed_id = next((pid for pid, fid in free.items() if fid == c.furniture_id), None)
        if c.placed_id is not None:
            del free[c.placed_id]
        elif stored[c.id]:
            name = defs[c.furniture_id].name if c.furniture_id in defs else "Ngăn kho"
            raise GameError("CONTAINER_NOT_EMPTY", f"{name} vẫn còn đồ bên trong, hãy lấy hết ra trước khi dọn nhé.", 409)
        else:
            containers.remove(c)
            db.delete(c)
    for pid, fid in free.items():
        c = StorageContainer(house_id=house_id, placed_id=pid, furniture_id=fid)
        db.add(c)
        containers.append(c)
    db.flush()
    return containers


def _house(db: Session, character_id: int) -> House:
    house = db.scalars(select(House).where(House.owner_id == character_id).order_by(House.id)).first()
    if house is None:
        raise GameError("NO_HOUSE", "Không tìm thấy nhà của bạn.", 404)
    return house


def capacity(house: House, furniture_id: str) -> tuple[float, int]:
    """(kg, số ô) của một ngăn kho, đã nhân hệ số theo mẫu nhà."""
    data = get_game_data()
    base = data.furniture.by_id()[furniture_id].storage
    mult = data.housing.template(house.template_id).storage_mult
    return round(base.max_kg * mult, 1), math.floor(base.slots * mult)


def view(db: Session, character: Character) -> dict[str, Any]:
    data = get_game_data()
    house = _house(db, character.id)
    containers = sync_containers(db, house.id)
    db.commit()
    stored = _items(db, [c.id for c in containers])
    out = []
    for c in containers:
        contents = {code: r.quantity for code, r in stored[c.id].items()}
        kg, slots = data.carry.measure(contents)
        max_kg, max_slots = capacity(house, c.furniture_id)
        out.append({
            "id": c.id, "placed_id": c.placed_id, "furniture_id": c.furniture_id,
            "name": data.furniture.by_id()[c.furniture_id].name,
            "weight": kg, "max_weight": max_kg, "slots": slots, "max_slots": max_slots,
            "items": [{"item_code": code, "quantity": contents[code]} for code in sorted(contents, key=sort_key)],
        })
    return {"containers": out}


# ---------- Chuyển đồ ----------
def _open(db: Session, user: User, container_id: int) -> tuple[Character, House, StorageContainer]:
    """Khóa nhân vật, kiểm tra ngăn kho là của mình và mình đang ở trong nhà."""
    from app.websocket.hub import hub

    character = get_character(db, user)
    lock_character(db, character.id)
    house = _house(db, character.id)
    container = db.get(StorageContainer, container_id, populate_existing=True)
    if container is None or container.placed_id is None:
        raise GameError("CONTAINER_NOT_FOUND", "Không tìm thấy ngăn kho này.", 404)
    if container.house_id != house.id:
        raise GameError("NOT_YOUR_STORAGE", "Chỉ chủ nhà mới mở được kho này.", 403)
    peer = hub.peers.get(character.id)
    if (peer.scene != f"house:{house.id}") if peer else character.map_id != HOME_MAP:
        raise GameError("NOT_AT_HOME", "Hãy vào nhà để dùng kho đồ.", 409)
    return character, house, container


def _put(db: Session, house: House, container: StorageContainer, rows: dict[str, StorageItem], code: str, want: int) -> int:
    """Cất tối đa `want` món vào ngăn kho, trả về số thực sự cất được."""
    max_kg, max_slots = capacity(house, container.furniture_id)
    room = get_game_data().carry.room_for({c: r.quantity for c, r in rows.items()}, code, max_kg, max_slots)
    n = min(want, room)
    if n > 0:
        row = rows.get(code)
        if row is None:
            row = rows[code] = StorageItem(container_id=container.id, item_code=code, quantity=0)
            db.add(row)
        row.quantity += n
    return n


def transfer(db: Session, user: User, container_id: int, code: str, qty: int, store: bool) -> dict[str, Any]:
    """Cất vào kho (store) hoặc lấy ra túi. Đủ chỗ mới chuyển, không chuyển một phần."""
    if qty <= 0:
        raise GameError("INVALID_QUANTITY", "Số lượng không hợp lệ.", 422)
    item = get_game_data().items.get(code)
    if item is None:
        raise GameError("UNKNOWN_ITEM", "Vật phẩm không tồn tại.", 422)
    character, house, container = _open(db, user, container_id)
    rows = _items(db, [container.id])[container.id]
    if store:
        left = remove_item(db, character.id, code, qty)
        if _put(db, house, container, rows, code, qty) < qty:
            raise GameError("STORAGE_FULL", f"Ngăn kho không đủ chỗ cho {qty} {item.name}.", 409)
    else:
        row = rows.get(code)
        if row is None or row.quantity < qty:
            raise GameError("NOT_ENOUGH_ITEMS", f"Trong kho không đủ {item.name}.", 409)
        left = add_item(db, character.id, code, qty)
        if row.quantity == qty:
            db.delete(row)
        else:
            row.quantity -= qty
    db.commit()
    return {"message": f"Đã {'cất' if store else 'lấy'} {qty} {item.name}.", "inventory": [{"item_code": code, "quantity": left}],
            "storage": view(db, character)}


def store_all(db: Session, user: User, container_id: int) -> dict[str, Any]:
    """Cất mọi thứ trong túi vào ngăn kho, được tới đâu hay tới đó."""
    character, house, container = _open(db, user, container_id)
    rows = _items(db, [container.id])[container.id]
    bag = {c: q for c, q in contents_of(db, character.id).items() if c in get_game_data().items}
    changes, moved = [], 0
    for code in sorted(bag, key=sort_key):
        n = _put(db, house, container, rows, code, bag[code])
        if n:
            changes.append({"item_code": code, "quantity": remove_item(db, character.id, code, n)})
            moved += n
    if not bag:
        raise GameError("BAG_EMPTY", "Túi đang trống, không có gì để cất.", 409)
    if not moved:
        raise GameError("STORAGE_FULL", "Ngăn kho đã đầy.", 409)
    db.commit()
    full = moved < sum(bag.values())
    return {"message": f"Đã cất {moved} món." + (" Ngăn kho đầy nên còn lại vài món trong túi." if full else ""),
            "inventory": changes, "storage": view(db, character)}


# ---------- Giao hàng ----------
def delivery_fee(contents: Contents) -> int:
    """Phí gửi về nhà: phí cố định + theo kg (làm tròn lên)."""
    carry = get_game_data().carry
    return carry.delivery.base_fee + math.ceil(carry.measure(contents)[0] * carry.delivery.fee_per_kg)


def deliver(db: Session, character: Character, contents: Contents) -> None:
    """Xếp hàng vào các ngăn kho ở nhà (chưa commit). Không đủ chỗ cho tất cả thì báo lỗi để hoàn tác cả đơn."""
    house = _house(db, character.id)
    containers = sync_containers(db, house.id)
    if not containers:
        raise GameError("NO_STORAGE", "Nhà bạn chưa có tủ hay hòm. Mua ở Xưởng Mộc rồi đặt trong nhà trước nhé.", 409)
    stored = _items(db, [c.id for c in containers])
    for code, qty in sorted(contents.items()):
        for c in containers:
            qty -= _put(db, house, c, stored[c.id], code, qty)
            if qty == 0:
                break
        if qty:
            raise GameError("STORAGE_FULL", "Kho ở nhà không đủ chỗ cho đơn hàng này.", 409)
    db.flush()


# ---------- Balo ----------
def upgrade_bag(db: Session, user: User, x: float, y: float) -> dict[str, Any]:
    from app.services.shop_service import require_shop_nearby

    carry = get_game_data().carry
    character = begin_action(db, user, x, y, cooldown="shop", map_id=HUB_MAP).character
    require_shop_nearby(character, lambda s: s.sells_bags)
    lock_character(db, character.id)
    db.refresh(character)
    if character.bag_level >= len(carry.backpacks):
        raise GameError("BAG_MAX", "Balo của bạn đã là loại lớn nhất rồi!", 409)
    nxt = carry.backpack(character.bag_level + 1)
    change_coins(db, character, -nxt.price, "bag_upgrade", ref=str(nxt.level))
    character.bag_level = nxt.level
    db.commit()
    return {"message": f"Đã đổi sang {nxt.name}: {nxt.slots} ô, {nxt.max_kg:g} kg."}
