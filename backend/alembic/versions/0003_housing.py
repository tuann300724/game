"""Giai đoạn 4: nhà ở, kho nội thất, đồ đã đặt, bố cục, lưu bút, lượt thích, bạn bè

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-02
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0003'
down_revision: str | None = '0002'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table('friendships',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('requester_id', sa.Integer(), nullable=False),
    sa.Column('addressee_id', sa.Integer(), nullable=False),
    sa.Column('status', sa.String(length=16), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('responded_at', sa.DateTime(), nullable=True),
    sa.ForeignKeyConstraint(['addressee_id'], ['characters.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['requester_id'], ['characters.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('requester_id', 'addressee_id', name='uq_friendship_pair')
    )
    with op.batch_alter_table('friendships', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_friendships_addressee_id'), ['addressee_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_friendships_requester_id'), ['requester_id'], unique=False)

    op.create_table('furniture_inventory',
    sa.Column('character_id', sa.Integer(), nullable=False),
    sa.Column('furniture_id', sa.String(length=64), nullable=False),
    sa.Column('quantity', sa.Integer(), nullable=False),
    sa.CheckConstraint('quantity >= 0', name='ck_furniture_inventory_quantity'),
    sa.ForeignKeyConstraint(['character_id'], ['characters.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('character_id', 'furniture_id')
    )
    op.create_table('houses',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('owner_id', sa.Integer(), nullable=False),
    sa.Column('template_id', sa.String(length=32), nullable=False),
    sa.Column('lot_index', sa.Integer(), nullable=False),
    sa.Column('wall_color', sa.String(length=7), nullable=False),
    sa.Column('roof_color', sa.String(length=7), nullable=False),
    sa.Column('fence_style', sa.String(length=32), nullable=False),
    sa.Column('mailbox_style', sa.String(length=32), nullable=False),
    sa.Column('sign_text', sa.String(length=40), nullable=False),
    sa.Column('floor_style', sa.String(length=32), nullable=False),
    sa.Column('wallpaper', sa.String(length=32), nullable=False),
    sa.Column('lighting', sa.String(length=32), nullable=False),
    sa.Column('lights_on', sa.Boolean(), nullable=False),
    sa.Column('access', sa.String(length=16), nullable=False),
    sa.Column('beauty_score', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.ForeignKeyConstraint(['owner_id'], ['characters.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('lot_index')
    )
    with op.batch_alter_table('houses', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_houses_beauty_score'), ['beauty_score'], unique=False)
        batch_op.create_index(batch_op.f('ix_houses_owner_id'), ['owner_id'], unique=False)

    op.create_table('guestbook',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('house_id', sa.Integer(), nullable=False),
    sa.Column('author_id', sa.Integer(), nullable=False),
    sa.Column('message', sa.String(length=500), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.ForeignKeyConstraint(['author_id'], ['characters.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['house_id'], ['houses.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('guestbook', schema=None) as batch_op:
        batch_op.create_index('ix_guestbook_house_created', ['house_id', 'created_at'], unique=False)

    op.create_table('house_layouts',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('house_id', sa.Integer(), nullable=False),
    sa.Column('slot', sa.Integer(), nullable=False),
    sa.Column('name', sa.String(length=40), nullable=False),
    sa.Column('data', sa.JSON(), nullable=False),
    sa.Column('saved_at', sa.DateTime(), nullable=False),
    sa.ForeignKeyConstraint(['house_id'], ['houses.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('house_id', 'slot', name='uq_house_layout_slot')
    )
    op.create_table('house_likes',
    sa.Column('house_id', sa.Integer(), nullable=False),
    sa.Column('character_id', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.ForeignKeyConstraint(['character_id'], ['characters.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['house_id'], ['houses.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('house_id', 'character_id')
    )
    op.create_table('placed_furniture',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('house_id', sa.Integer(), nullable=False),
    sa.Column('furniture_id', sa.String(length=64), nullable=False),
    sa.Column('floor', sa.Integer(), nullable=False),
    sa.Column('layer', sa.String(length=8), nullable=False),
    sa.Column('x', sa.Integer(), nullable=False),
    sa.Column('y', sa.Integer(), nullable=False),
    sa.Column('rotation', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.CheckConstraint('rotation >= 0 AND rotation <= 3', name='ck_placed_rotation'),
    sa.ForeignKeyConstraint(['house_id'], ['houses.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('placed_furniture', schema=None) as batch_op:
        batch_op.create_index('ix_placed_house_floor', ['house_id', 'floor'], unique=False)



def downgrade() -> None:
    with op.batch_alter_table('placed_furniture', schema=None) as batch_op:
        batch_op.drop_index('ix_placed_house_floor')

    op.drop_table('placed_furniture')
    op.drop_table('house_likes')
    op.drop_table('house_layouts')
    with op.batch_alter_table('guestbook', schema=None) as batch_op:
        batch_op.drop_index('ix_guestbook_house_created')

    op.drop_table('guestbook')
    with op.batch_alter_table('houses', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_houses_owner_id'))
        batch_op.drop_index(batch_op.f('ix_houses_beauty_score'))

    op.drop_table('houses')
    op.drop_table('furniture_inventory')
    with op.batch_alter_table('friendships', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_friendships_requester_id'))
        batch_op.drop_index(batch_op.f('ix_friendships_addressee_id'))

    op.drop_table('friendships')
