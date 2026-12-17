"""Túi đồ và tiền — mọi thay đổi vật phẩm/tiền đều đi qua đây."""
from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.models import Character, CurrencyTransaction, InventoryItem
from app.services import catch_service
from app.services.errors import GameError
from app.services.game_data import get_game_data

MAX_STACK = 9999
_CATEGORY_ORDER = {"seed": 0, "crop": 1, "fish": 2, "treasure": 3, "bait": 4, "gear": 5, "medicine": 6}


@dataclass(frozen=True)
class BagLoad:
    """Túi đang chứa bao nhiêu so với sức chứa của balo."""

    level: int
    name: str
    weight: float
    max_weight: float
    slots: int
    max_slots: int

    @property
    def ratio(self) -> float:
        return self.weight / self.max_weight

    @property
    def heavy(self) -> bool:
        return self.ratio >= get_game_data().carry.load.heavy_from


def lock_character(db: Session, character_id: int) -> None:
    """Khóa hàng nhân vật tới khi commit để các thao tác đồ/xu của cùng người chạy lần lượt."""
    db.flush()
    db.execute(update(Character).where(Character.id == character_id).values(coins=Character.coins),
               execution_options={"synchronize_session": False})


def contents_of(db: Session, character_id: int) -> dict[str, int]:
    rows = db.execute(select(InventoryItem.item_code, InventoryItem.quantity).where(InventoryItem.character_id == character_id))
    return {code: qty for code, qty in rows}


def bag_load(db: Session, character_id: int, contents: dict[str, int] | None = None) -> BagLoad:
    carry = get_game_data().carry
    bag = carry.backpack(db.scalar(select(Character.bag_level).where(Character.id == character_id)) or 1)
    kg, slots = carry.measure(contents_of(db, character_id) if contents is None else contents)
    if contents is None or any(c.startswith(catch_service.FISH) for c in contents):
        kg = max(0.0, kg + catch_service.extra_kg(db, character_id))  # cá to nhỏ khác nhau
    return BagLoad(bag.level, bag.name, round(kg, 3), bag.max_kg, slots, bag.slots)


def bag_room(db: Session, character_id: int, item_code: str) -> int:
    """Túi còn nhận thêm được bao nhiêu món này."""
    contents = contents_of(db, character_id)
    load = bag_load(db, character_id, contents)
    carry = get_game_data().carry
    extra = load.weight - carry.measure(contents)[0]
    return carry.room_for(contents, item_code, load.max_weight - extra, load.max_slots)


def can_hold_fish(db: Session, character_id: int, item_code: str, kg: float) -> bool:
    """Túi còn chỗ cho đúng con cá nặng chừng này không."""
    contents = contents_of(db, character_id)
    load, carry = bag_load(db, character_id, contents), get_game_data().carry
    slots = carry.measure(contents | {item_code: contents.get(item_code, 0) + 1})[1]
    return load.weight + kg <= load.max_weight + 1e-6 and slots <= load.max_slots


def sort_key(item_code: str) -> tuple[int, str]:
    item = get_game_data().items.get(item_code)
    return (_CATEGORY_ORDER.get(item.category, 9), item.name) if item else (9, item_code)


def _row(db: Session, character_id: int, item_code: str) -> InventoryItem | None:
    return db.scalar(
        select(InventoryItem).where(InventoryItem.character_id == character_id, InventoryItem.item_code == item_code)
        .execution_options(populate_existing=True)
    )


def quantity_of(db: Session, character_id: int, item_code: str) -> int:
    row = _row(db, character_id, item_code)
    return row.quantity if row else 0


def add_item(db: Session, character_id: int, item_code: str, qty: int) -> int:
    """Thêm vật phẩm, trả về số lượng mới. Vượt khối lượng hoặc số ô của balo thì báo lỗi, không thêm gì."""
    if item_code not in get_game_data().items:
        raise GameError("UNKNOWN_ITEM", "Vật phẩm không tồn tại.", 422)
    if qty <= 0:
        raise GameError("INVALID_QUANTITY", "Số lượng không hợp lệ.", 422)
    lock_character(db, character_id)
    if bag_room(db, character_id, item_code) < qty:
        load, item = bag_load(db, character_id), get_game_data().items[item_code]
        if load.weight + item.weight * qty > load.max_weight:
            why = f"Túi nặng quá rồi ({load.weight:.1f}/{load.max_weight:g} kg)"
        else:
            why = f"Túi hết ô trống ({load.slots}/{load.max_slots} ô)"
        raise GameError("BAG_FULL", f"{why}, không mang thêm {qty} {item.name} được.", 409)
    row = _row(db, character_id, item_code)
    if row is None:
        row = InventoryItem(character_id=character_id, item_code=item_code, quantity=0)
        db.add(row)
    if row.quantity + qty > MAX_STACK:
        raise GameError("STACK_FULL", f"Túi chỉ chứa tối đa {MAX_STACK} món mỗi loại.", 409)
    row.quantity += qty
    db.flush()
    return row.quantity


def remove_item(db: Session, character_id: int, item_code: str, qty: int) -> int:
    """Bớt vật phẩm, trả về số lượng còn lại. Thiếu thì báo lỗi, không bớt gì."""
    if qty <= 0:
        raise GameError("INVALID_QUANTITY", "Số lượng không hợp lệ.", 422)
    row = _row(db, character_id, item_code)
    if row is None or row.quantity < qty:
        name = get_game_data().items.get(item_code)
        raise GameError("NOT_ENOUGH_ITEMS", f"Bạn không đủ {name.name if name else 'vật phẩm'}.", 409)
    row.quantity -= qty
    catch_service.take(db, character_id, item_code, qty)  # cá: bỏ luôn dòng riêng của các con vừa lấy
    remaining = row.quantity
    if remaining == 0:
        db.delete(row)
    db.flush()
    return remaining


def list_items(db: Session, character_id: int) -> list[dict[str, object]]:
    items = get_game_data().items
    rows = db.scalars(select(InventoryItem).where(InventoryItem.character_id == character_id))
    fish = catch_service.units(db, character_id)
    out = []
    for r in rows:
        item = items.get(r.item_code)
        if item is None:  # vật phẩm đã bị gỡ khỏi data/: vẫn hiện để không mất dữ liệu
            out.append({"item_code": r.item_code, "name": r.item_code, "category": "unknown", "quantity": r.quantity,
                        "sell_price": 0, "color": "#cccccc"})
            continue
        out.append({"item_code": r.item_code, "name": item.name, "category": item.category, "quantity": r.quantity,
                    "sell_price": item.sell_price, "color": item.color,
                    **({"units": fish[r.item_code]} if r.item_code in fish else {})})
    out.sort(key=lambda e: sort_key(str(e["item_code"])))
    return out


def change_coins(db: Session, character: Character, delta: int, reason: str, ref: str | None = None) -> int:
    """Cộng/trừ xu và ghi sổ cái. Không đủ xu thì báo lỗi."""
    if character.coins + delta < 0:
        raise GameError("NOT_ENOUGH_COINS", "Bạn không đủ xu.", 409, details={"need": -delta, "have": character.coins})
    character.coins += delta
    db.add(CurrencyTransaction(character_id=character.id, delta=delta, balance_after=character.coins, reason=reason, ref=ref))
    return character.coins
