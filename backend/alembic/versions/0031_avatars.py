"""Ảnh đại diện người chơi tải lên

Revision ID: 0031
Revises: 0030
Create Date: 2026-12-18
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0031'
down_revision: str | None = '0030'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column('characters', sa.Column('avatar', sa.String(32), nullable=True))
    op.create_table(
        'character_avatars',
        sa.Column('character_id', sa.Integer(), sa.ForeignKey('characters.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('token', sa.String(32), nullable=False),
        sa.Column('image', sa.LargeBinary(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
    )
    op.create_index('ix_character_avatars_token', 'character_avatars', ['token'], unique=True)


def downgrade() -> None:
    op.drop_table('character_avatars')
    op.drop_column('characters', 'avatar')
