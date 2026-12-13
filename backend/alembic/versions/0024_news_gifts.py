"""Thông báo của quản trị viên và hộp quà của người chơi

Revision ID: 0024
Revises: 0023
Create Date: 2026-12-13
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0024'
down_revision: str | None = '0023'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        'announcements',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('kind', sa.String(16), nullable=False),
        sa.Column('title', sa.String(80), nullable=False),
        sa.Column('body', sa.Text(), nullable=False),
        sa.Column('on_board', sa.Boolean(), nullable=False),
        sa.Column('in_chat', sa.Boolean(), nullable=False),
        sa.Column('author', sa.String(32), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('expires_at', sa.DateTime(), nullable=True),
    )
    op.create_index('ix_announcements_expires_at', 'announcements', ['expires_at'])
    op.create_table(
        'gifts',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('character_id', sa.Integer(), sa.ForeignKey('characters.id', ondelete='CASCADE'), nullable=False),
        sa.Column('message', sa.String(200), nullable=False),
        sa.Column('coins', sa.Integer(), nullable=False),
        sa.Column('items', sa.JSON(), nullable=False),
        sa.Column('author', sa.String(32), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('claimed_at', sa.DateTime(), nullable=True),
        sa.CheckConstraint('coins >= 0', name='ck_gifts_coins'),
    )
    op.create_index('ix_gifts_character_id', 'gifts', ['character_id'])


def downgrade() -> None:
    op.drop_table('gifts')
    op.drop_table('announcements')
