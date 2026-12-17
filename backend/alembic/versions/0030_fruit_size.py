"""Khu vườn: trái chín để trên cây to dần

Revision ID: 0030
Revises: 0029
Create Date: 2026-12-17
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0030'
down_revision: str | None = '0029'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column('farm_plots', sa.Column('ripe_minutes', sa.Float(), nullable=False, server_default='0'))


def downgrade() -> None:
    op.drop_column('farm_plots', 'ripe_minutes')
