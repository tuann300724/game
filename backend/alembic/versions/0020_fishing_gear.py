"""Cần câu có độ bền, mồi câu; người chơi cũ giữ mọi cần đã nâng và được tặng giun

Revision ID: 0020
Revises: 0019
Create Date: 2026-12-11
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0020'
down_revision: str | None = '0019'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Số liệu lúc cập nhật (chốt tại đây để đổi data/ về sau không làm đổi migration)
DURABILITY = {1: 40, 2: 60, 3: 90, 4: 130}
GIFT = {'code': 'bait_worm', 'qty': 20}


def upgrade() -> None:
    op.add_column('characters', sa.Column('bait_id', sa.String(length=32), server_default='worm', nullable=False))
    op.add_column('characters', sa.Column('free_bait_day', sa.Integer(), nullable=True))
    op.add_column('characters', sa.Column('free_repair_day', sa.Integer(), nullable=True))
    op.create_table(
        'character_rods',
        sa.Column('character_id', sa.Integer(), nullable=False),
        sa.Column('rod_level', sa.Integer(), nullable=False),
        sa.Column('durability', sa.Integer(), nullable=False),
        sa.CheckConstraint('durability >= 0', name='ck_character_rods_durability'),
        sa.ForeignKeyConstraint(['character_id'], ['characters.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('character_id', 'rod_level'),
    )
    with op.batch_alter_table('fishing_sessions') as batch_op:
        batch_op.add_column(sa.Column('request_id', sa.String(length=36), nullable=True))
        batch_op.add_column(sa.Column('bait_id', sa.String(length=32), nullable=True))
        batch_op.add_column(sa.Column('power', sa.Float(), nullable=True))
        batch_op.add_column(sa.Column('spot_x', sa.Float(), nullable=True))
        batch_op.add_column(sa.Column('spot_y', sa.Float(), nullable=True))
        batch_op.create_unique_constraint('uq_fishing_sessions_request', ['character_id', 'request_id'])

    conn = op.get_bind()
    for level, durability in DURABILITY.items():
        conn.execute(sa.text('INSERT INTO character_rods (character_id, rod_level, durability) '
                             'SELECT id, :level, :durability FROM characters WHERE rod_level >= :level'),
                     {'level': level, 'durability': durability})
    conn.execute(sa.text('UPDATE characters SET rod_level = :top WHERE rod_level > :top'), {'top': max(DURABILITY)})
    conn.execute(sa.text('INSERT INTO inventory_items (character_id, item_code, quantity, updated_at) '
                         'SELECT id, :code, :qty, CURRENT_TIMESTAMP FROM characters'), GIFT)


def downgrade() -> None:
    conn = op.get_bind()
    # Bản cũ chỉ biết một cần duy nhất: giữ lại cần tốt nhất đã có, bỏ mồi
    conn.execute(sa.text('UPDATE characters SET rod_level = COALESCE((SELECT MAX(r.rod_level) FROM character_rods r '
                         'WHERE r.character_id = characters.id), rod_level)'))
    for table in ('inventory_items', 'storage_items'):
        conn.execute(sa.text(f"DELETE FROM {table} WHERE item_code IN ('bait_worm', 'bait_dough', 'bait_shrimp', 'bait_sparkle')"))
    with op.batch_alter_table('fishing_sessions') as batch_op:
        batch_op.drop_constraint('uq_fishing_sessions_request', type_='unique')
        for column in ('spot_y', 'spot_x', 'power', 'bait_id', 'request_id'):
            batch_op.drop_column(column)
    op.drop_table('character_rods')
    with op.batch_alter_table('characters') as batch_op:
        for column in ('free_repair_day', 'free_bait_day', 'bait_id'):
            batch_op.drop_column(column)
