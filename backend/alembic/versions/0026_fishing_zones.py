"""Giai đoạn 8A: khu câu cá mới, thuyền, chuyến ra khơi, say sóng

Revision ID: 0026
Revises: 0025
Create Date: 2026-12-17
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0026'
down_revision: str | None = '0025'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _character() -> sa.Column:
    return sa.Column('character_id', sa.Integer(), sa.ForeignKey('characters.id', ondelete='CASCADE'), nullable=False)


def upgrade() -> None:
    op.create_table(
        'zone_unlocks', _character(),
        sa.Column('zone_id', sa.String(16), nullable=False),
        sa.Column('unlocked_at', sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint('character_id', 'zone_id'),
    )
    op.create_table(
        'boats', _character(),
        sa.Column('boat_id', sa.String(16), nullable=False),
        sa.Column('bought_at', sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint('character_id', 'boat_id'),
    )
    op.create_table(
        'boat_trips',
        sa.Column('id', sa.Integer(), primary_key=True), _character(),
        sa.Column('zone_id', sa.String(16), nullable=False),
        sa.Column('boat_id', sa.String(16), nullable=False),
        sa.Column('rented', sa.Boolean(), nullable=False),
        sa.Column('ice_box', sa.String(16), nullable=False),
        sa.Column('cost', sa.Integer(), nullable=False),
        sa.Column('status', sa.String(16), nullable=False),
        sa.Column('started_at', sa.DateTime(), nullable=False),
        sa.Column('ends_at', sa.DateTime(), nullable=False),
        sa.Column('ended_at', sa.DateTime(), nullable=True),
        sa.Column('anchor_x', sa.Float(), nullable=True),
        sa.Column('anchor_y', sa.Float(), nullable=True),
        sa.Column('hold', sa.JSON(), nullable=False),
        sa.CheckConstraint('cost >= 0', name='ck_boat_trips_cost'),
    )
    active = sa.text("status = 'active'")
    op.create_index('uq_boat_trips_active', 'boat_trips', ['character_id'], unique=True, sqlite_where=active, postgresql_where=active)
    op.create_index('ix_boat_trips_character', 'boat_trips', ['character_id', 'status'])
    op.create_table(
        'fishing_spots', _character(),
        sa.Column('spot_id', sa.String(24), nullable=False),
        sa.Column('stock', sa.Integer(), nullable=False),
        sa.Column('caught', sa.Integer(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint('character_id', 'spot_id'),
        sa.CheckConstraint('stock >= 0', name='ck_fishing_spots_stock'),
    )
    op.add_column('fishing_sessions', sa.Column('fishing_spot', sa.String(24), nullable=True))
    op.add_column('fishing_sessions', sa.Column('zone_mult', sa.Float(), nullable=False, server_default='1'))
    op.add_column('character_vitals', sa.Column('seasick', sa.Float(), nullable=False, server_default='0'))


def downgrade() -> None:
    # Bản cũ không có các bản đồ này: server cũ tự đưa nhân vật về đảo nhà khi thấy bản đồ lạ
    op.drop_column('character_vitals', 'seasick')
    op.drop_column('fishing_sessions', 'zone_mult')
    op.drop_column('fishing_sessions', 'fishing_spot')
    for table in ('fishing_spots', 'boat_trips', 'boats', 'zone_unlocks'):
        op.drop_table(table)
