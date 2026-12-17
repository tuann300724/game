"""Khu vườn: đột biến, thu hoạch nhiều lần, dụng cụ, luống mua thêm, quầy nhập hàng

Revision ID: 0029
Revises: 0028
Create Date: 2026-12-17
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0029'
down_revision: str | None = '0028'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PLOT_COLUMNS = ('color', 'weather_mut', 'roll', 'mutated_at', 'harvests', 'boost_until', 'boost_mult', 'luck_until', 'luck_mult')


def upgrade() -> None:
    op.add_column('farm_plots', sa.Column('color', sa.String(16), nullable=True))
    op.add_column('farm_plots', sa.Column('weather_mut', sa.String(16), nullable=True))
    op.add_column('farm_plots', sa.Column('roll', sa.Integer(), nullable=False, server_default='0'))
    op.add_column('farm_plots', sa.Column('mutated_at', sa.DateTime(), nullable=True))
    op.add_column('farm_plots', sa.Column('harvests', sa.Integer(), nullable=False, server_default='0'))
    op.add_column('farm_plots', sa.Column('boost_until', sa.DateTime(), nullable=True))
    op.add_column('farm_plots', sa.Column('boost_mult', sa.Float(), nullable=False, server_default='1'))
    op.add_column('farm_plots', sa.Column('luck_until', sa.DateTime(), nullable=True))
    op.add_column('farm_plots', sa.Column('luck_mult', sa.Float(), nullable=False, server_default='1'))
    op.add_column('characters', sa.Column('garden_beds', sa.Integer(), nullable=False, server_default='0'))
    op.create_table(
        'garden_devices',
        sa.Column('character_id', sa.Integer(), sa.ForeignKey('characters.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('tile_x', sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column('tile_y', sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column('gear_id', sa.String(32), nullable=False),
        sa.Column('expires_at', sa.DateTime(), nullable=False),
    )
    op.create_table(
        'garden_purchases',
        sa.Column('character_id', sa.Integer(), sa.ForeignKey('characters.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('item_code', sa.String(64), primary_key=True),
        sa.Column('restock', sa.Integer(), nullable=False),
        sa.Column('quantity', sa.Integer(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table('garden_purchases')
    op.drop_table('garden_devices')
    op.drop_column('characters', 'garden_beds')
    for name in reversed(PLOT_COLUMNS):
        op.drop_column('farm_plots', name)
