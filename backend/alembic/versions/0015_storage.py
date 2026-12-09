"""Cấp balo, kho đồ ở nhà (ngăn kho và vật phẩm trong kho)

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-08
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0015'
down_revision: str | None = '0014'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column('characters', sa.Column('bag_level', sa.Integer(), server_default='1', nullable=False))
    op.create_table(
        'storage_containers',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('house_id', sa.Integer(), nullable=False),
        sa.Column('placed_id', sa.Integer(), nullable=True),
        sa.Column('furniture_id', sa.String(length=64), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['house_id'], ['houses.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['placed_id'], ['placed_furniture.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('placed_id', name='uq_storage_containers_placed'),
    )
    op.create_index('ix_storage_containers_house_id', 'storage_containers', ['house_id'])
    op.create_table(
        'storage_items',
        sa.Column('container_id', sa.Integer(), nullable=False),
        sa.Column('item_code', sa.String(length=64), nullable=False),
        sa.Column('quantity', sa.Integer(), nullable=False),
        sa.CheckConstraint('quantity > 0', name='ck_storage_items_quantity'),
        sa.ForeignKeyConstraint(['container_id'], ['storage_containers.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('container_id', 'item_code'),
    )


def downgrade() -> None:
    op.drop_table('storage_items')
    op.drop_index('ix_storage_containers_house_id', table_name='storage_containers')
    op.drop_table('storage_containers')
    op.drop_column('characters', 'bag_level')
