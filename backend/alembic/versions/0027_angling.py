"""Giai đoạn 8B: từng con cá (cân nặng, độ tươi), phụ kiện câu, kỷ lục, giải đấu tuần

Revision ID: 0027
Revises: 0026
Create Date: 2026-12-17
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0027'
down_revision: str | None = '0026'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _character() -> sa.Column:
    return sa.Column('character_id', sa.Integer(), sa.ForeignKey('characters.id', ondelete='CASCADE'), nullable=False)


def upgrade() -> None:
    op.create_table(
        'fish_catches', sa.Column('id', sa.Integer(), primary_key=True), _character(),
        sa.Column('item_code', sa.String(64), nullable=False),
        sa.Column('place', sa.String(8), nullable=False),
        sa.Column('length', sa.Float(), nullable=False),
        sa.Column('kg', sa.Float(), nullable=False),
        sa.Column('freshness', sa.Float(), nullable=False),
        sa.Column('fresh_at', sa.DateTime(), nullable=False),
        sa.Column('caught_at', sa.DateTime(), nullable=False),
        sa.CheckConstraint('kg > 0', name='ck_fish_catches_kg'),
        sa.CheckConstraint('freshness >= 0 AND freshness <= 1', name='ck_fish_catches_freshness'),
    )
    op.create_index('ix_fish_catches_owner', 'fish_catches', ['character_id', 'place', 'item_code'])
    op.create_table(
        'character_tackle', _character(),
        sa.Column('tackle_id', sa.String(24), nullable=False),
        sa.Column('bought_at', sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint('character_id', 'tackle_id'),
    )
    op.create_table(
        'fishing_records', sa.Column('fish_id', sa.String(64), primary_key=True), _character(),
        sa.Column('kg', sa.Float(), nullable=False),
        sa.Column('length', sa.Float(), nullable=False),
        sa.Column('caught_at', sa.DateTime(), nullable=False),
    )
    op.create_index('ix_fishing_records_character_id', 'fishing_records', ['character_id'])
    op.create_table(
        'weekly_contests',
        sa.Column('week', sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column('theme', sa.String(24), nullable=False),
        sa.Column('starts_at', sa.DateTime(), nullable=False),
        sa.Column('ends_at', sa.DateTime(), nullable=False),
        sa.Column('paid_at', sa.DateTime(), nullable=True),
    )
    op.create_table(
        'contest_entries',
        sa.Column('week', sa.Integer(), sa.ForeignKey('weekly_contests.week', ondelete='CASCADE'), nullable=False), _character(),
        sa.Column('joined_at', sa.DateTime(), nullable=False),
        sa.Column('kg', sa.Float(), nullable=False),
        sa.Column('fish_id', sa.String(64), nullable=True),
        sa.Column('caught_at', sa.DateTime(), nullable=True),
        sa.Column('rank', sa.Integer(), nullable=True),
        sa.PrimaryKeyConstraint('week', 'character_id'),
    )
    op.create_index('ix_contest_entries_rank', 'contest_entries', ['week', 'kg'])
    # Con cá (hoặc báu vật) server chọn sẵn lúc quăng cần, cùng thông số ván chơi; không bao giờ gửi cho client trước khi kéo xong
    op.add_column('fishing_sessions', sa.Column('plan', sa.JSON(), nullable=True))
    op.add_column('characters', sa.Column('fish_pity', sa.Integer(), nullable=False, server_default='0'))
    op.add_column('collection_book', sa.Column('best_kg', sa.Float(), nullable=False, server_default='0'))


def downgrade() -> None:
    # Bản cũ chỉ biết cần cấp 1–4 và bốn loại mồi đầu
    conn = op.get_bind()
    conn.execute(sa.text('DELETE FROM character_rods WHERE rod_level > 4'))
    conn.execute(sa.text('UPDATE characters SET rod_level = (SELECT MAX(r.rod_level) FROM character_rods r WHERE r.character_id = characters.id) WHERE rod_level > 4'))
    conn.execute(sa.text("UPDATE characters SET bait_id = 'worm' WHERE bait_id NOT IN ('worm', 'dough', 'shrimp', 'sparkle')"))
    op.drop_column('collection_book', 'best_kg')
    op.drop_column('characters', 'fish_pity')
    op.drop_column('fishing_sessions', 'plan')
    for table in ('contest_entries', 'weekly_contests', 'fishing_records', 'character_tackle', 'fish_catches'):
        op.drop_table(table)
