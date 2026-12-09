"""Tủ đồ, bộ trang phục, giỏ mua sắm, tồn kho; món đang mặc của nhân vật cũ được giữ lại trong tủ

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-08
"""
from __future__ import annotations

import json
from collections.abc import Sequence
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op


revision: str = '0014'
down_revision: str | None = '0013'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ONE_PIECE = {'dress', 'dress_bow', 'pinafore', 'overalls'}


def upgrade() -> None:
    wardrobe = op.create_table(
        'wardrobe_items',
        sa.Column('character_id', sa.Integer(), nullable=False),
        sa.Column('item_code', sa.String(length=64), nullable=False),
        sa.Column('acquired_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['character_id'], ['characters.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('character_id', 'item_code'),
    )
    op.create_table(
        'outfit_presets',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('character_id', sa.Integer(), nullable=False),
        sa.Column('slot', sa.Integer(), nullable=False),
        sa.Column('name', sa.String(length=32), nullable=False),
        sa.Column('data', sa.JSON(), nullable=False),
        sa.Column('saved_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['character_id'], ['characters.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('character_id', 'slot', name='uq_outfit_presets_slot'),
    )
    op.create_table(
        'shopping_baskets',
        sa.Column('character_id', sa.Integer(), nullable=False),
        sa.Column('shop_id', sa.String(length=32), nullable=False),
        sa.Column('items', sa.JSON(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('expires_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['character_id'], ['characters.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('character_id'),
    )
    op.create_table(
        'shop_stock',
        sa.Column('shop_id', sa.String(length=32), nullable=False),
        sa.Column('item_code', sa.String(length=64), nullable=False),
        sa.Column('day', sa.Integer(), nullable=False),
        sa.Column('sold', sa.Integer(), nullable=False),
        sa.CheckConstraint('sold >= 0', name='ck_shop_stock_sold'),
        sa.PrimaryKeyConstraint('shop_id', 'item_code'),
    )
    # Trước đây mọi món đều mặc tự do: giữ lại những món nhân vật đang mặc.
    # Quần bị che dưới đồ một mảnh cũng vào tủ, chỉ gỡ khỏi bộ đang mặc.
    conn = op.get_bind()
    characters = sa.table('characters', sa.column('id', sa.Integer), sa.column('hair_style', sa.String),
                          sa.column('outfit', sa.String), sa.column('look', sa.JSON))
    now = datetime.now(UTC).replace(tzinfo=None)
    for c in conn.execute(sa.select(characters)).all():
        look = json.loads(c.look) if isinstance(c.look, str) else (c.look or {})
        worn = {'hair_style': c.hair_style, 'outfit': c.outfit,
                **{k: look[k] for k in ('bottom', 'shoes', 'headwear', 'accessory') if look.get(k)}}
        conn.execute(wardrobe.insert(), [
            {'character_id': c.id, 'item_code': f'{slot}:{choice}', 'acquired_at': now} for slot, choice in worn.items()
        ])
        if c.outfit in ONE_PIECE and 'bottom' in look:
            look = {k: v for k, v in look.items() if k != 'bottom'}
            conn.execute(sa.update(characters).where(characters.c.id == c.id).values(look=look))


def downgrade() -> None:
    op.drop_table('shop_stock')
    op.drop_table('shopping_baskets')
    op.drop_table('outfit_presets')
    op.drop_table('wardrobe_items')
