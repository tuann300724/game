"""Mở thăm nhà: nhà đang có chuyển từ "riêng tư" sang "chỉ bạn bè"

Trước bản này game không có chỗ chọn quyền vào nhà, nên mọi nhà "private" đều là giá trị mặc định chứ không phải ý chủ nhà.

Revision ID: 0025
Revises: 0024
Create Date: 2026-12-17
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op


revision: str = '0025'
down_revision: str | None = '0024'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("UPDATE houses SET access = 'friends' WHERE access = 'private'")


def downgrade() -> None:
    # Bản cũ không cho ai vào nhà người khác dù đặt quyền gì, nên không cần đổi lại
    pass
