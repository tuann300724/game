"""Giai đoạn 5: nhiệm vụ hằng ngày, bộ đếm tiến trình, thành tựu; index cho bảng xếp hạng

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-02
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0004'
down_revision: str | None = '0003'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table('achievements',
    sa.Column('character_id', sa.Integer(), nullable=False),
    sa.Column('achievement_id', sa.String(length=64), nullable=False),
    sa.Column('unlocked_at', sa.DateTime(), nullable=False),
    sa.ForeignKeyConstraint(['character_id'], ['characters.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('character_id', 'achievement_id')
    )
    op.create_table('quest_progress',
    sa.Column('character_id', sa.Integer(), nullable=False),
    sa.Column('stat_key', sa.String(length=64), nullable=False),
    sa.Column('value', sa.BigInteger(), nullable=False),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.ForeignKeyConstraint(['character_id'], ['characters.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('character_id', 'stat_key')
    )
    op.create_table('quests',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('character_id', sa.Integer(), nullable=False),
    sa.Column('quest_def_id', sa.String(length=64), nullable=False),
    sa.Column('npc_id', sa.String(length=64), nullable=False),
    sa.Column('day', sa.Date(), nullable=False),
    sa.Column('status', sa.String(length=16), nullable=False),
    sa.Column('progress', sa.Integer(), nullable=False),
    sa.Column('target', sa.Integer(), nullable=False),
    sa.Column('accepted_at', sa.DateTime(), nullable=True),
    sa.Column('completed_at', sa.DateTime(), nullable=True),
    sa.Column('claimed_at', sa.DateTime(), nullable=True),
    sa.ForeignKeyConstraint(['character_id'], ['characters.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('character_id', 'quest_def_id', 'day', name='uq_quest_per_day')
    )
    with op.batch_alter_table('quests', schema=None) as batch_op:
        batch_op.create_index('ix_quests_character_day', ['character_id', 'day'], unique=False)

    with op.batch_alter_table('character_skills', schema=None) as batch_op:
        batch_op.create_index('ix_character_skills_rank', ['skill_code', 'level', 'exp'], unique=False)

    with op.batch_alter_table('characters', schema=None) as batch_op:
        batch_op.create_index('ix_characters_coins', ['coins'], unique=False)
        batch_op.create_index('ix_characters_level_exp', ['level', 'exp'], unique=False)


    _backfill_progress()


def _backfill_progress() -> None:
    """Bù bộ đếm từ dữ liệu có sẵn để người chơi cũ không mất công (thành tựu mở khi họ chơi tiếp/mở bảng thành tựu)."""
    now = sa.func.current_timestamp()
    stats = [
        ("fish_caught", "SELECT character_id, SUM(count) FROM collection_book GROUP BY character_id"),
        ("fish_species", "SELECT character_id, COUNT(*) FROM collection_book GROUP BY character_id"),
        ("house_bought", "SELECT owner_id, COUNT(*) FROM houses GROUP BY owner_id"),
        ("beauty_max", "SELECT owner_id, MAX(beauty_score) FROM houses GROUP BY owner_id"),
        ("coins_earned", "SELECT character_id, SUM(delta) FROM currency_transactions WHERE reason = 'shop_sell' GROUP BY character_id"),
    ]
    conn = op.get_bind()
    table = sa.table(
        "quest_progress",
        sa.column("character_id", sa.Integer),
        sa.column("stat_key", sa.String),
        sa.column("value", sa.BigInteger),
        sa.column("updated_at", sa.DateTime),
    )
    for key, query in stats:
        rows = conn.execute(sa.text(query)).fetchall()
        values = [{"character_id": cid, "stat_key": key, "value": int(v or 0)} for cid, v in rows if v]
        for v in values:
            conn.execute(table.insert().values(**v, updated_at=now))


def downgrade() -> None:
    with op.batch_alter_table('characters', schema=None) as batch_op:
        batch_op.drop_index('ix_characters_level_exp')
        batch_op.drop_index('ix_characters_coins')

    with op.batch_alter_table('character_skills', schema=None) as batch_op:
        batch_op.drop_index('ix_character_skills_rank')

    with op.batch_alter_table('quests', schema=None) as batch_op:
        batch_op.drop_index('ix_quests_character_day')

    op.drop_table('quests')
    op.drop_table('quest_progress')
    op.drop_table('achievements')
