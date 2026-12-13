"""Việc làm ở thành phố: lượt làm theo ngày và tiến độ nghề

Revision ID: 0022
Revises: 0021
Create Date: 2026-12-12
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0022'
down_revision: str | None = '0021'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        'job_shifts',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('character_id', sa.Integer(), nullable=False),
        sa.Column('job', sa.String(length=16), nullable=False),
        sa.Column('day', sa.Date(), nullable=False),
        sa.Column('turn', sa.Integer(), nullable=False),
        sa.Column('status', sa.String(length=8), nullable=False),
        sa.Column('task', sa.JSON(), nullable=False),
        sa.Column('started_at', sa.DateTime(), nullable=False),
        sa.Column('expires_at', sa.DateTime(), nullable=False),
        sa.Column('finished_at', sa.DateTime(), nullable=True),
        sa.Column('pay', sa.Integer(), nullable=False),
        sa.CheckConstraint('pay >= 0', name='ck_job_shifts_pay'),
        sa.ForeignKeyConstraint(['character_id'], ['characters.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('character_id', 'job', 'day', 'turn', name='uq_job_shifts_turn'),
    )
    op.create_table(
        'job_progress',
        sa.Column('character_id', sa.Integer(), nullable=False),
        sa.Column('job', sa.String(length=16), nullable=False),
        sa.Column('completed', sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(['character_id'], ['characters.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('character_id', 'job'),
    )


def downgrade() -> None:
    op.drop_table('job_progress')
    op.drop_table('job_shifts')
