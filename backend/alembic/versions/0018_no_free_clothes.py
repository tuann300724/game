"""Hết đồ cơ bản miễn phí: nhân vật cũ giữ bộ đang mặc, tóc đang dùng và các món trong bộ đã lưu

Revision ID: 0018
Revises: 0017
Create Date: 2026-12-08
"""
from __future__ import annotations

import json
from collections.abc import Sequence
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op


revision: str = '0018'
down_revision: str | None = '0017'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Số liệu lúc viết migration (data/character.json)
DEFAULTS = {'female': {'bottom': 'track_navy', 'shoes': 'pink', 'headwear': 'none', 'accessory': 'clip_bow'},
            'male': {'bottom': 'track_black', 'shoes': 'white', 'headwear': 'none', 'accessory': 'none'},
            'neutral': {'bottom': 'jeans', 'shoes': 'white', 'headwear': 'none', 'accessory': 'none'}}
ONE_PIECE = {'dress', 'overalls', 'dress_bow', 'pinafore', 'jumpsuit'}
HAIR = {
    '#5b4636': 'chestnut',
    '#2f2a3a': 'black',
    '#f6d47a': 'honey',
    '#f49ac1': 'pink',
    '#9fc9f5': 'sky',
    '#b9a3ee': 'lavender',
    '#e8846a': 'orange',
    '#f2f0ea': 'white',
    '#8c4136': 'auburn',
    '#6b3f2e': 'brown'
}


def _json(value):
    return json.loads(value) if isinstance(value, str) else (value or {})


def upgrade() -> None:
    conn = op.get_bind()
    characters = sa.table('characters', *(sa.column(c) for c in ('id', 'gender', 'hair_style', 'hair_color', 'outfit', 'look')))
    presets = sa.table('outfit_presets', sa.column('character_id'), sa.column('data'))
    wardrobe = sa.table('wardrobe_items', sa.column('character_id', sa.Integer), sa.column('item_code', sa.String),
                        sa.column('acquired_at', sa.DateTime))
    now = datetime.now(UTC).replace(tzinfo=None)
    saved: dict[int, list[dict]] = {}
    for p in conn.execute(sa.select(presets)).all():
        saved.setdefault(p.character_id, []).append(_json(p.data).get('slots', {}))
    for c in conn.execute(sa.select(characters)).all():
        look = {k: v for k, v in _json(c.look).items() if k in ('bottom', 'shoes', 'headwear', 'accessory')}
        worn = {**DEFAULTS.get(c.gender, {}), **look, 'hair_style': c.hair_style, 'outfit': c.outfit}
        if c.outfit in ONE_PIECE:
            worn.pop('bottom', None)
        keep = {f'{slot}:{choice}' for slots in (worn, *saved.get(c.id, [])) for slot, choice in slots.items() if choice != 'none'}
        if c.hair_color.lower() in HAIR:
            keep.add(f'hair_color:{HAIR[c.hair_color.lower()]}')
        have = set(conn.scalars(sa.select(wardrobe.c.item_code).where(wardrobe.c.character_id == c.id)))
        if keep - have:
            conn.execute(wardrobe.insert(), [{'character_id': c.id, 'item_code': code, 'acquired_at': now} for code in sorted(keep - have)])


def downgrade() -> None:
    pass  # đồ đã tặng không gây hại ở bản cũ
