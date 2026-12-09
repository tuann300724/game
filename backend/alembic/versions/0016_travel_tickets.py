"""Vé xe buýt / tàu giữa làng và Thành phố Mây Xanh

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-08
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0016'
down_revision: str | None = '0015'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        'travel_tickets',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('character_id', sa.Integer(), nullable=False),
        sa.Column('line', sa.String(length=16), nullable=False),
        sa.Column('from_map', sa.String(length=32), nullable=False),
        sa.Column('to_map', sa.String(length=32), nullable=False),
        sa.Column('price', sa.Integer(), nullable=False),
        sa.Column('bought_at', sa.DateTime(), nullable=False),
        sa.Column('expires_at', sa.DateTime(), nullable=False),
        sa.Column('used_at', sa.DateTime(), nullable=True),
        sa.CheckConstraint('price >= 0', name='ck_travel_tickets_price'),
        sa.ForeignKeyConstraint(['character_id'], ['characters.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_travel_tickets_character_id', 'travel_tickets', ['character_id'])


def downgrade() -> None:
    # Bản cũ không biết thành phố: get_character tự đưa nhân vật ở bản đồ lạ về đảo nhà
    op.drop_index('ix_travel_tickets_character_id', table_name='travel_tickets')
    op.drop_table('travel_tickets')
