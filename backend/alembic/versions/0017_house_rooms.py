"""Nhà chia phòng: phòng của từng món nội thất, kiểu dáng thiết bị cố định

Cột houses.template_id và placed_furniture.floor đã có từ trước. Đồ cũ giữ nguyên tọa độ ở bước này;
server dời chúng vào phòng lúc khởi động (house_service.convert_legacy_houses), đếm đủ từng món rồi mới ghi.

Revision ID: 0017
Revises: 0016
Create Date: 2026-12-08
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0017'
down_revision: str | None = '0016'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column('placed_furniture', sa.Column('room_id', sa.String(length=32), nullable=True))
    op.create_table(
        'house_fixtures',
        sa.Column('house_id', sa.Integer(), nullable=False),
        sa.Column('fixture_id', sa.String(length=32), nullable=False),
        sa.Column('skin', sa.String(length=32), nullable=False),
        sa.ForeignKeyConstraint(['house_id'], ['houses.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('house_id', 'fixture_id'),
    )


def downgrade() -> None:
    # Không mất món nào, nhưng tọa độ theo phòng mới: bản cũ cần bày lại đồ
    op.drop_table('house_fixtures')
    op.drop_column('placed_furniture', 'room_id')
