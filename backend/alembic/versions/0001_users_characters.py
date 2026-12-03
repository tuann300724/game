"""Tạo bảng users và characters

Revision ID: 0001
Revises:
Create Date: 2026-12-02
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0001"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("username", sa.String(length=32), nullable=False),
        sa.Column("password_hash", sa.String(length=128), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("last_login_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_users_username", "users", ["username"], unique=True)

    op.create_table(
        "characters",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(length=32), nullable=False),
        sa.Column("name_key", sa.String(length=32), nullable=False),
        sa.Column("hair_color", sa.String(length=7), nullable=False),
        sa.Column("shirt_color", sa.String(length=7), nullable=False),
        sa.Column("map_id", sa.String(length=32), nullable=False),
        sa.Column("pos_x", sa.Float(), nullable=False),
        sa.Column("pos_y", sa.Float(), nullable=False),
        sa.Column("pos_updated_at", sa.DateTime(), nullable=False),
        sa.Column("coins", sa.BigInteger(), nullable=False),
        sa.Column("level", sa.Integer(), nullable=False),
        sa.Column("exp", sa.BigInteger(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("user_id", name="uq_characters_user_id"),
        sa.CheckConstraint("coins >= 0", name="ck_characters_coins_non_negative"),
        sa.CheckConstraint("level >= 1", name="ck_characters_level_positive"),
        sa.CheckConstraint("exp >= 0", name="ck_characters_exp_non_negative"),
    )
    op.create_index("ix_characters_name_key", "characters", ["name_key"], unique=True)


def downgrade() -> None:
    op.drop_index("ix_characters_name_key", table_name="characters")
    op.drop_table("characters")
    op.drop_index("ix_users_username", table_name="users")
    op.drop_table("users")
