"""Ao cá ở đảo nhà: cấp ao và cá đang nuôi

Revision ID: 0019
Revises: 0018
Create Date: 2026-12-11
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0019'
down_revision: str | None = '0018'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column('characters', sa.Column('pond_level', sa.Integer(), server_default='1', nullable=False))
    op.create_table(
        'pond_fish',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('character_id', sa.Integer(), nullable=False),
        sa.Column('fish_id', sa.String(length=64), nullable=False),
        sa.Column('nickname', sa.String(length=32), nullable=True),
        sa.Column('grown_hours', sa.Float(), nullable=False),
        sa.Column('fed_at', sa.DateTime(), nullable=True),
        sa.Column('released_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['character_id'], ['characters.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_pond_fish_character_id', 'pond_fish', ['character_id'])


def downgrade() -> None:
    op.drop_index('ix_pond_fish_character_id', table_name='pond_fish')
    op.drop_table('pond_fish')
    # Bản cũ không biết món "cá lớn": trả về cá thường cùng loài
    conn = op.get_bind()
    for table, owner in (('inventory_items', 'character_id'), ('storage_items', 'container_id')):
        rows = conn.execute(sa.text(f"SELECT {owner} AS o, item_code, quantity FROM {table} WHERE item_code LIKE 'bigfish%'")).all()
        for r in rows:
            p = {'o': r.o, 'old': r.item_code, 'new': r.item_code.removeprefix('big'), 'q': r.quantity}
            if conn.execute(sa.text(f"UPDATE {table} SET quantity = quantity + :q WHERE {owner} = :o AND item_code = :new"), p).rowcount:
                conn.execute(sa.text(f"DELETE FROM {table} WHERE {owner} = :o AND item_code = :old"), p)
            else:
                conn.execute(sa.text(f"UPDATE {table} SET item_code = :new WHERE {owner} = :o AND item_code = :old"), p)
    op.drop_column('characters', 'pond_level')
