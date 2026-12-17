"""Xác minh tài khoản qua email

Revision ID: 0028
Revises: 0027
Create Date: 2026-12-17
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0028'
down_revision: str | None = '0027'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Thêm cột trực tiếp, không dùng batch: batch dựng lại cả bảng users trên SQLite
    op.add_column('users', sa.Column('email', sa.String(254), nullable=True))
    op.create_index('ix_users_email', 'users', ['email'], unique=True)
    op.create_table(
        'email_challenges',
        sa.Column('id', sa.String(48), primary_key=True),
        sa.Column('purpose', sa.String(12), nullable=False),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=True),
        sa.Column('username', sa.String(32), nullable=False),
        sa.Column('password_hash', sa.String(128), nullable=True),
        sa.Column('email', sa.String(254), nullable=True),
        sa.Column('code_hash', sa.String(64), nullable=True),
        sa.Column('attempts', sa.Integer(), nullable=False),
        sa.Column('sends', sa.Integer(), nullable=False),
        sa.Column('sent_at', sa.DateTime(), nullable=True),
        sa.Column('expires_at', sa.DateTime(), nullable=False),
    )
    op.create_index('ix_email_challenges_expires_at', 'email_challenges', ['expires_at'])
    op.create_table(
        'trusted_devices',
        sa.Column('token_hash', sa.String(64), primary_key=True),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('expires_at', sa.DateTime(), nullable=False),
    )
    op.create_index('ix_trusted_devices_user_id', 'trusted_devices', ['user_id'])


def downgrade() -> None:
    op.drop_table('trusted_devices')
    op.drop_table('email_challenges')
    op.drop_index('ix_users_email', table_name='users')
    op.drop_column('users', 'email')
