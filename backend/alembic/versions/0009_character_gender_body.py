"""Thêm giới tính (gender) và thể trạng (body_type) cho nhân vật

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-03
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0009'
down_revision: str | None = '0008'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table('characters', schema=None) as batch_op:
        batch_op.add_column(sa.Column('gender', sa.String(length=16), server_default='neutral', nullable=False))
        batch_op.add_column(sa.Column('body_type', sa.String(length=16), server_default='normal', nullable=False))


def downgrade() -> None:
    with op.batch_alter_table('characters', schema=None) as batch_op:
        batch_op.drop_column('body_type')
        batch_op.drop_column('gender')
