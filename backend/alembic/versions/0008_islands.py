"""Đảo riêng: nhà không còn gắn lô ở Sảnh, người chơi cũ chuyển về đảo nhà, dời luống ruộng sang đảo

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-03
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0008'
down_revision: str | None = '0007'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Ảnh chụp số liệu lúc viết migration (migration không được phụ thuộc data/ có thể đổi về sau):
# - khối ruộng cũ ở Sảnh: ô x 40..54, y 28..37 → trên đảo riêng: x 24..38, y 13..22 (dời -16, -15)
# - điểm xuất phát trên đảo riêng (trước cửa nhà): (672, 340)
OLD_FARM = (40, 54, 28, 37)
FARM_SHIFT = (-16, -15)
HOME_SPAWN = (672.0, 340.0)


def upgrade() -> None:
    # lot_index cho phép NULL (ràng buộc UNIQUE giữ nguyên: nhiều giá trị NULL không vi phạm UNIQUE)
    with op.batch_alter_table('houses', schema=None) as batch_op:
        batch_op.alter_column('lot_index', existing_type=sa.INTEGER(), nullable=True)
    op.execute("UPDATE houses SET lot_index = NULL")

    # Luống ruộng: trong khối ruộng cũ thì dời sang đảo riêng, ngoài khối (không thể xảy ra) thì bỏ
    x0, x1, y0, y1 = OLD_FARM
    dx, dy = FARM_SHIFT
    op.execute(sa.text(
        "DELETE FROM farm_plots WHERE tile_x < :x0 OR tile_x > :x1 OR tile_y < :y0 OR tile_y > :y1"
    ).bindparams(x0=x0, x1=x1, y0=y0, y1=y1))
    op.execute(sa.text("UPDATE farm_plots SET tile_x = tile_x + :dx, tile_y = tile_y + :dy").bindparams(dx=dx, dy=dy))

    # Mọi người chơi bắt đầu lại trước cửa nhà trên đảo riêng (nhà được tặng khi vào game lần tới)
    op.execute(sa.text(
        "UPDATE characters SET map_id = 'home', pos_x = :x, pos_y = :y, pos_updated_at = CURRENT_TIMESTAMP"
    ).bindparams(x=HOME_SPAWN[0], y=HOME_SPAWN[1]))


def downgrade() -> None:
    x0, _x1, y0, _y1 = OLD_FARM
    dx, dy = FARM_SHIFT
    op.execute(sa.text("UPDATE farm_plots SET tile_x = tile_x - :dx, tile_y = tile_y - :dy").bindparams(dx=dx, dy=dy))
    op.execute("UPDATE characters SET map_id = 'island'")
    # Nhà được tặng không có lô ở Sảnh cũ: xóa để cột lot_index có thể NOT NULL trở lại
    op.execute("DELETE FROM houses WHERE lot_index IS NULL")
    with op.batch_alter_table('houses', schema=None) as batch_op:
        batch_op.alter_column('lot_index', existing_type=sa.INTEGER(), nullable=False)
