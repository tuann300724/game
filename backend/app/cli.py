"""Lệnh quản lý chạy từ terminal.

    python -m app.cli create-admin <tên>      # hỏi mật khẩu (không hiện khi gõ)
    python -m app.cli promote <tên>           # cấp quyền admin cho tài khoản có sẵn
    python -m app.cli demote <tên>            # gỡ quyền admin
"""
from __future__ import annotations

import argparse
import getpass
import sys

from sqlalchemy import select

from app.database import SessionLocal
from app.models import User
from app.services.admin_service import ensure_admin


def _set_flag(name: str, value: bool) -> int:
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.username == name.strip().lower()))
        if user is None:
            print(f"Không tìm thấy tài khoản '{name}'.", file=sys.stderr)
            return 1
        user.is_admin = value
        if value:
            user.is_active = True
        db.commit()
        print(f"Đã {'cấp' if value else 'gỡ'} quyền admin cho '{user.username}'.")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli", description="Quản lý Đảo Kẹo Bông")
    sub = parser.add_subparsers(dest="cmd", required=True)
    create = sub.add_parser("create-admin", help="Tạo tài khoản admin (hoặc cấp quyền nếu đã có)")
    create.add_argument("username")
    sub.add_parser("promote", help="Cấp quyền admin").add_argument("username")
    sub.add_parser("demote", help="Gỡ quyền admin").add_argument("username")
    args = parser.parse_args(argv)

    if args.cmd == "create-admin":
        with SessionLocal() as db:
            exists = db.scalar(select(User).where(User.username == args.username.strip().lower())) is not None
        password = ""
        if not exists:
            password = getpass.getpass("Mật khẩu admin (≥ 8 ký tự): ")
            if password != getpass.getpass("Nhập lại mật khẩu: "):
                print("Hai lần nhập không khớp.", file=sys.stderr)
                return 1
        try:
            with SessionLocal() as db:
                user, created = ensure_admin(db, args.username, password)
        except ValueError as exc:
            print(str(exc), file=sys.stderr)
            return 1
        print(f"{'Đã tạo' if created else 'Đã cấp quyền cho'} admin '{user.username}'.")
        return 0
    return _set_flag(args.username, args.cmd == "promote")


if __name__ == "__main__":
    raise SystemExit(main())
