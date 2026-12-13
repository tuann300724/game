"""Trang cá nhân: lời giới thiệu, trạng thái, màu và nền thẻ, món khoe, phần ẩn

Revision ID: 0021
Revises: 0020
Create Date: 2026-12-13
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0021'
down_revision: str | None = '0020'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        'character_profiles',
        sa.Column('character_id', sa.Integer(), nullable=False),
        sa.Column('status', sa.String(length=80), nullable=False),
        sa.Column('bio', sa.String(length=300), nullable=False),
        sa.Column('theme', sa.String(length=16), nullable=False),
        sa.Column('pattern', sa.String(length=16), nullable=False),
        sa.Column('showcase', sa.JSON(), nullable=False),
        sa.Column('hidden', sa.JSON(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['character_id'], ['characters.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('character_id'),
    )


def downgrade() -> None:
    op.drop_table('character_profiles')
