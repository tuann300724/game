"""Sức khỏe nhân vật: character_vitals, status_effects; chuyển characters.energy sang character_vitals.stamina

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-08
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0013'
down_revision: str | None = '0012'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        'character_vitals',
        sa.Column('character_id', sa.Integer(), nullable=False),
        sa.Column('stamina', sa.Float(), server_default='100', nullable=False),
        sa.Column('health', sa.Float(), server_default='100', nullable=False),
        sa.Column('body_temp', sa.Float(), server_default='37', nullable=False),
        sa.Column('wetness', sa.Float(), server_default='0', nullable=False),
        sa.Column('cold_minutes', sa.Float(), server_default='0', nullable=False),
        sa.Column('resting', sa.String(length=8), server_default='idle', nullable=False),
        sa.Column('relaxed', sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column('last_work_at', sa.DateTime(), nullable=True),
        sa.Column('last_tick_at', sa.DateTime(), nullable=False),
        sa.Column('revision', sa.Integer(), server_default='0', nullable=False),
        sa.CheckConstraint('stamina >= 0 AND stamina <= 100', name='ck_vitals_stamina'),
        sa.CheckConstraint('health >= 0 AND health <= 100', name='ck_vitals_health'),
        sa.CheckConstraint('wetness >= 0 AND wetness <= 100', name='ck_vitals_wetness'),
        sa.ForeignKeyConstraint(['character_id'], ['characters.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('character_id'),
    )
    op.create_table(
        'status_effects',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('character_id', sa.Integer(), nullable=False),
        sa.Column('category', sa.String(length=16), nullable=False),
        sa.Column('kind', sa.String(length=32), nullable=False),
        sa.Column('severity', sa.Float(), server_default='0', nullable=False),
        sa.Column('progress_minutes', sa.Float(), server_default='0', nullable=False),
        sa.Column('untreated_minutes', sa.Float(), server_default='0', nullable=False),
        sa.Column('started_at', sa.DateTime(), nullable=False),
        sa.Column('ends_at', sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(['character_id'], ['characters.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_status_effects_character_ends', 'status_effects', ['character_id', 'ends_at'])
    op.execute(
        "INSERT INTO character_vitals (character_id, stamina, last_tick_at) "
        "SELECT id, energy, COALESCE(energy_updated_at, updated_at) FROM characters"
    )
    # ALTER trực tiếp, không dùng batch: batch sẽ dựng lại cả bảng characters trên SQLite
    op.execute("ALTER TABLE characters DROP COLUMN energy_updated_at")
    op.execute("ALTER TABLE characters DROP COLUMN energy")


def downgrade() -> None:
    op.add_column('characters', sa.Column('energy', sa.Integer(), server_default='100', nullable=False))
    op.add_column('characters', sa.Column('energy_updated_at', sa.DateTime(), nullable=True))
    op.execute(
        "UPDATE characters SET "
        "energy = COALESCE((SELECT CAST(stamina AS INTEGER) FROM character_vitals WHERE character_id = characters.id), 100), "
        "energy_updated_at = (SELECT last_tick_at FROM character_vitals WHERE character_id = characters.id)"
    )
    op.drop_index('ix_status_effects_character_ends', table_name='status_effects')
    op.drop_table('status_effects')
    op.drop_table('character_vitals')
