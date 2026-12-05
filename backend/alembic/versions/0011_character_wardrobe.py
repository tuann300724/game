"""Tủ đồ: kiểu tóc và trang phục cho nhân vật

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-05
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0011'
down_revision: str | None = '0010'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table('characters', schema=None) as batch_op:
        batch_op.add_column(sa.Column('hair_style', sa.String(length=16), server_default='classic', nullable=False))
        batch_op.add_column(sa.Column('outfit', sa.String(length=16), server_default='tee', nullable=False))


def downgrade() -> None:
    with op.batch_alter_table('characters', schema=None) as batch_op:
        batch_op.drop_column('outfit')
        batch_op.drop_column('hair_style')
