"""Ảnh đại diện do người chơi tải lên.

Trình duyệt đã cắt vuông và nén lại, nhưng server không tin: chỉ nhận JPEG đúng cỡ, rồi ghép lại file từ những phần
cần để hiện ảnh. Thông tin kèm theo (EXIF, vị trí chụp), ghi chú và dữ liệu lạ nhét sau ảnh đều bị bỏ.
Ảnh nằm trong database vì ổ đĩa trên Render bị xóa mỗi lần triển khai lại.
"""
from __future__ import annotations

import base64
import binascii
import secrets
from typing import Any

from sqlalchemy.orm import Session
from sqlalchemy import select

from app.models import Character, CharacterAvatar, User
from app.services import character_service
from app.services.errors import GameError
from app.services.inventory_service import lock_character

SIZE = 256  # px mỗi cạnh, khớp AVATAR_SIZE ở frontend/src/ui/avatarEditor.js
MAX_BYTES = 80_000

_SOI, _EOI, _SOS, _DHT, _DQT, _DRI, _APP0 = 0xD8, 0xD9, 0xDA, 0xC4, 0xDB, 0xDD, 0xE0
_FRAMES = (0xC0, 0xC1, 0xC2)  # JPEG thường và JPEG tải dần


def _bad() -> GameError:
    return GameError("BAD_IMAGE", "Không đọc được ảnh này. Chọn một ảnh JPG, PNG hoặc WebP khác nhé.", 422)


def clean_jpeg(raw: bytes) -> bytes:
    """Đi qua từng đoạn của file JPEG, kiểm tra kích thước và chỉ chép lại các đoạn cần để giải mã."""
    if raw[:2] != bytes((0xFF, _SOI)):
        raise _bad()
    out, pos, frame, scans = bytearray(raw[:2]), 2, False, 0
    while True:
        if pos + 2 > len(raw) or raw[pos] != 0xFF:
            raise _bad()
        marker = raw[pos + 1]
        if marker == _EOI:
            if not frame or not scans:
                raise _bad()
            return bytes(out + raw[pos:pos + 2])  # dữ liệu sau điểm kết thúc bị bỏ
        if pos + 4 > len(raw):
            raise _bad()
        length = int.from_bytes(raw[pos + 2:pos + 4], "big")
        end = pos + 2 + length
        if length < 2 or end > len(raw):
            raise _bad()
        body = raw[pos + 4:end]
        if marker in _FRAMES:
            if frame or len(body) < 6:
                raise _bad()
            height, width = int.from_bytes(body[1:3], "big"), int.from_bytes(body[3:5], "big")
            if body[0] != 8 or (width, height) != (SIZE, SIZE) or body[5] not in (1, 3):
                raise GameError("BAD_IMAGE_SIZE", f"Ảnh đại diện phải đúng {SIZE}×{SIZE} điểm ảnh.", 422)
            frame = True
        elif marker == _SOS:
            if not frame:
                raise _bad()
            scans += 1
            # Dữ liệu nén chạy tới dấu FF thật kế tiếp (FF00 và FFD0–FFD7 thuộc về dữ liệu)
            while end + 1 < len(raw) and not (raw[end] == 0xFF and raw[end + 1] != 0 and not 0xD0 <= raw[end + 1] <= 0xD7):
                end += 1
        elif marker not in (_DHT, _DQT, _DRI, _APP0):
            # EXIF, ICC, ghi chú: bỏ. Loại đoạn lạ khác: không nhận
            if not (0xE1 <= marker <= 0xEF or marker == 0xFE):
                raise _bad()
            pos = end
            continue
        out += raw[pos:end]
        pos = end


def upload(db: Session, user: User, image: str) -> dict[str, Any]:
    try:
        raw = base64.b64decode(image, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise _bad() from exc
    if len(raw) > MAX_BYTES:
        raise GameError("IMAGE_TOO_BIG", "Ảnh nặng quá, chọn ảnh khác giúp mình nhé.", 413)
    clean = clean_jpeg(raw)
    me = character_service.get_character(db, user)
    lock_character(db, me.id)
    row = db.get(CharacterAvatar, me.id)
    if row is None:
        row = CharacterAvatar(character_id=me.id)
        db.add(row)
    # Địa chỉ ảnh là chuỗi ngẫu nhiên, đổi ảnh là đổi địa chỉ nên trình duyệt không giữ ảnh cũ
    row.image, row.token = clean, secrets.token_hex(12)
    me.avatar = row.token
    db.commit()
    return {"message": "Đã đổi ảnh đại diện!", "avatar": me.avatar}


def remove(db: Session, character: Character) -> None:
    """Gỡ ảnh, về lại gương mặt nhân vật (chưa commit)."""
    row = db.get(CharacterAvatar, character.id)
    if row is not None:
        db.delete(row)
    character.avatar = None


def remove_mine(db: Session, user: User) -> dict[str, Any]:
    remove(db, character_service.get_character(db, user))
    db.commit()
    return {"message": "Đã gỡ ảnh đại diện.", "avatar": None}


def image_of(db: Session, token: str) -> bytes:
    image = db.scalar(select(CharacterAvatar.image).where(CharacterAvatar.token == token))
    if image is None:
        raise GameError("NOT_FOUND", "Không tìm thấy ảnh.", 404)
    return image
