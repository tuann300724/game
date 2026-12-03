"""Túi đồ và tiền — mọi thay đổi vật phẩm/tiền đều đi qua đây."""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Character, CurrencyTransaction, InventoryItem
from app.services.errors import GameError
from app.services.game_data import get_game_data

MAX_STACK = 9999


def _row(db: Session, character_id: int, item_code: str) -> InventoryItem | None:
    return db.scalar(
        select(InventoryItem).where(InventoryItem.character_id == character_id, InventoryItem.item_code == item_code)
    )


def quantity_of(db: Session, character_id: int, item_code: str) -> int:
    row = _row(db, character_id, item_code)
    return row.quantity if row else 0


def add_item(db: Session, character_id: int, item_code: str, qty: int) -> int:
    """Thêm vật phẩm, trả về số lượng mới."""
    if item_code not in get_game_data().items:
        raise GameError("UNKNOWN_ITEM", "Vật phẩm không tồn tại.", 422)
    if qty <= 0:
        raise GameError("INVALID_QUANTITY", "Số lượng không hợp lệ.", 422)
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
    remaining = row.quantity
    if remaining == 0:
        db.delete(row)
    db.flush()
    return remaining


def list_items(db: Session, character_id: int) -> list[dict[str, object]]:
    items = get_game_data().items
    rows = db.scalars(select(InventoryItem).where(InventoryItem.character_id == character_id))
    out = []
    for r in rows:
        item = items.get(r.item_code)
        if item is None:  # vật phẩm đã bị gỡ khỏi data/: vẫn hiện để không mất dữ liệu
            out.append({"item_code": r.item_code, "name": r.item_code, "category": "unknown", "quantity": r.quantity,
                        "sell_price": 0, "color": "#cccccc"})
            continue
        out.append({"item_code": r.item_code, "name": item.name, "category": item.category, "quantity": r.quantity,
                    "sell_price": item.sell_price, "color": item.color})
    order = {"seed": 0, "crop": 1, "fish": 2, "unknown": 3}
    out.sort(key=lambda e: (order.get(str(e["category"]), 9), str(e["name"])))
    return out


def change_coins(db: Session, character: Character, delta: int, reason: str, ref: str | None = None) -> int:
    """Cộng/trừ xu và ghi sổ cái. Không đủ xu thì báo lỗi."""
    if character.coins + delta < 0:
        raise GameError("NOT_ENOUGH_COINS", "Bạn không đủ xu.", 409, details={"need": -delta, "have": character.coins})
    character.coins += delta
    db.add(CurrencyTransaction(character_id=character.id, delta=delta, balance_after=character.coins, reason=reason, ref=ref))
    return character.coins
