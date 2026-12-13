"""Dịch chuyển nhanh: giờ dịch chuyển gần nhất của nhân vật

Revision ID: 0023
Revises: 0022
Create Date: 2026-12-13
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0023'
down_revision: str | None = '0022'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column('characters', sa.Column('teleported_at', sa.DateTime(), nullable=True))


def downgrade() -> None:
    op.drop_column('characters', 'teleported_at')
