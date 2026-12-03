"""Giai đoạn 3: túi đồ, sổ cái tiền, kỹ năng, câu cá, sổ sưu tầm, ruộng; thêm characters.rod_level

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-02
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0002'
down_revision: str | None = '0001'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table('character_skills',
    sa.Column('character_id', sa.Integer(), nullable=False),
    sa.Column('skill_code', sa.String(length=32), nullable=False),
    sa.Column('level', sa.Integer(), nullable=False),
    sa.Column('exp', sa.BigInteger(), nullable=False),
    sa.ForeignKeyConstraint(['character_id'], ['characters.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('character_id', 'skill_code')
    )
    op.create_table('collection_book',
    sa.Column('character_id', sa.Integer(), nullable=False),
    sa.Column('fish_id', sa.String(length=64), nullable=False),
    sa.Column('count', sa.Integer(), nullable=False),
    sa.Column('best_size', sa.Float(), nullable=False),
    sa.Column('first_caught_at', sa.DateTime(), nullable=False),
    sa.Column('last_caught_at', sa.DateTime(), nullable=False),
    sa.ForeignKeyConstraint(['character_id'], ['characters.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('character_id', 'fish_id')
    )
    op.create_table('currency_transactions',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('character_id', sa.Integer(), nullable=False),
    sa.Column('delta', sa.BigInteger(), nullable=False),
    sa.Column('balance_after', sa.BigInteger(), nullable=False),
    sa.Column('reason', sa.String(length=32), nullable=False),
    sa.Column('ref', sa.String(length=64), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.ForeignKeyConstraint(['character_id'], ['characters.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('currency_transactions', schema=None) as batch_op:
        batch_op.create_index('ix_currency_tx_character_created', ['character_id', 'created_at'], unique=False)

    op.create_table('farm_plots',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('character_id', sa.Integer(), nullable=False),
    sa.Column('tile_x', sa.Integer(), nullable=False),
    sa.Column('tile_y', sa.Integer(), nullable=False),
    sa.Column('state', sa.String(length=16), nullable=False),
    sa.Column('crop_id', sa.String(length=32), nullable=True),
    sa.Column('planted_at', sa.DateTime(), nullable=True),
    sa.Column('last_watered_at', sa.DateTime(), nullable=True),
    sa.Column('wet_until', sa.DateTime(), nullable=True),
    sa.Column('growth_minutes', sa.Float(), nullable=False),
    sa.Column('growth_updated_at', sa.DateTime(), nullable=True),
    sa.Column('withered_at', sa.DateTime(), nullable=True),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.ForeignKeyConstraint(['character_id'], ['characters.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('character_id', 'tile_x', 'tile_y', name='uq_farm_plot_tile')
    )
    with op.batch_alter_table('farm_plots', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_farm_plots_character_id'), ['character_id'], unique=False)

    op.create_table('fishing_sessions',
    sa.Column('id', sa.String(length=36), nullable=False),
    sa.Column('character_id', sa.Integer(), nullable=False),
    sa.Column('location', sa.String(length=16), nullable=False),
    sa.Column('rod_level', sa.Integer(), nullable=False),
    sa.Column('cast_at', sa.DateTime(), nullable=False),
    sa.Column('bite_at', sa.DateTime(), nullable=False),
    sa.Column('status', sa.String(length=16), nullable=False),
    sa.Column('result_fish_id', sa.String(length=64), nullable=True),
    sa.Column('resolved_at', sa.DateTime(), nullable=True),
    sa.ForeignKeyConstraint(['character_id'], ['characters.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('fishing_sessions', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_fishing_sessions_character_id'), ['character_id'], unique=False)

    op.create_table('inventory_items',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('character_id', sa.Integer(), nullable=False),
    sa.Column('item_code', sa.String(length=64), nullable=False),
    sa.Column('quantity', sa.Integer(), nullable=False),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.CheckConstraint('quantity > 0', name='ck_inventory_quantity_positive'),
    sa.ForeignKeyConstraint(['character_id'], ['characters.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('character_id', 'item_code', name='uq_inventory_character_item')
    )
    with op.batch_alter_table('inventory_items', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_inventory_items_character_id'), ['character_id'], unique=False)

    with op.batch_alter_table('characters', schema=None) as batch_op:
        batch_op.add_column(sa.Column('rod_level', sa.Integer(), server_default='1', nullable=False))



def downgrade() -> None:
    with op.batch_alter_table('characters', schema=None) as batch_op:
        batch_op.drop_column('rod_level')

    with op.batch_alter_table('inventory_items', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_inventory_items_character_id'))

    op.drop_table('inventory_items')
    with op.batch_alter_table('fishing_sessions', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_fishing_sessions_character_id'))

    op.drop_table('fishing_sessions')
    with op.batch_alter_table('farm_plots', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_farm_plots_character_id'))

    op.drop_table('farm_plots')
    with op.batch_alter_table('currency_transactions', schema=None) as batch_op:
        batch_op.drop_index('ix_currency_tx_character_created')

    op.drop_table('currency_transactions')
    op.drop_table('collection_book')
    op.drop_table('character_skills')
