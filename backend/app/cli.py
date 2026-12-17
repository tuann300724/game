"""Lệnh quản lý chạy từ terminal.

    python -m app.cli create-admin <tên>      # hỏi mật khẩu (không hiện khi gõ)
    python -m app.cli promote <tên>           # cấp quyền admin cho tài khoản có sẵn
    python -m app.cli demote <tên>            # gỡ quyền admin
    python -m app.cli init-secret             # tạo SECRET_KEY riêng trong .env nếu chưa có
    python -m app.cli set-mail                # hỏi Gmail + mật khẩu ứng dụng, lưu vào .env rồi gửi thử
    python -m app.cli test-mail <email>       # gửi thử một email để kiểm tra SMTP_*
"""
from __future__ import annotations

import argparse
import getpass
import secrets
import sys

from sqlalchemy import select

from app.config import DEV_SECRET, ROOT_DIR, get_settings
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


def _save_env(values: dict[str, str]) -> None:
    """Đổi vài dòng trong .env, giữ nguyên phần còn lại."""
    path = ROOT_DIR / ".env"
    lines = path.read_text(encoding="utf-8-sig").splitlines() if path.exists() else []
    for key, value in values.items():
        at = next((i for i, line in enumerate(lines) if line.startswith(f"{key}=")), None)
        if at is None:
            lines.append(f"{key}={value}")
        else:
            lines[at] = f"{key}={value}"
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def _set_mail() -> int:
    now = get_settings().smtp_username
    user = input(f"Gmail dùng để gửi mã{f' [{now}]' if now else ''}: ").strip() or now
    print("Dán mật khẩu ứng dụng rồi bấm Enter (chữ không hiện ra là bình thường).")
    password = "".join(getpass.getpass("Mật khẩu ứng dụng: ").split())  # Google hiện mật khẩu có dấu cách cho dễ đọc
    if "@" not in user or len(password) != 16:
        print(f"Chưa đúng: mật khẩu ứng dụng có 16 ký tự, bạn vừa nhập {len(password)}. Chưa lưu gì.", file=sys.stderr)
        return 1
    _save_env({"SMTP_HOST": "smtp.gmail.com", "SMTP_PORT": "587", "SMTP_USERNAME": user, "SMTP_PASSWORD": password, "MAIL_FROM": f"Dao Keo Bong <{user}>"})
    get_settings.cache_clear()
    print("Đã lưu. Đang gửi thử...")
    return _test_mail(user)


def _init_secret() -> int:
    """Khóa mặc định nằm công khai trong mã nguồn: ai biết cũng giả được phiên đăng nhập, nên cho người ngoài vào thì phải đổi."""
    if get_settings().secret_key != DEV_SECRET:
        print("Đã có SECRET_KEY riêng.")
        return 0
    _save_env({"SECRET_KEY": secrets.token_urlsafe(48)})
    print("Đã tạo SECRET_KEY riêng trong .env (giữ kín file này).")
    return 0


def _test_mail(to: str) -> int:
    from app.services import mailer
    from app.services.errors import GameError

    if not get_settings().smtp_host:
        print("Chưa điền SMTP_HOST trong .env.", file=sys.stderr)
        return 1
    try:
        mailer.send_code(to, "123456", "ban", 10, "register")
    except GameError as exc:
        print(f"{exc.message}\nLỗi gốc: {exc.__cause__}", file=sys.stderr)
        return 1
    print(f"Đã gửi email thử tới {to}. Không thấy thì xem mục thư rác.")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli", description="Quản lý Đảo Kẹo Bông")
    sub = parser.add_subparsers(dest="cmd", required=True)
    create = sub.add_parser("create-admin", help="Tạo tài khoản admin (hoặc cấp quyền nếu đã có)")
    create.add_argument("username")
    sub.add_parser("promote", help="Cấp quyền admin").add_argument("username")
    sub.add_parser("demote", help="Gỡ quyền admin").add_argument("username")
    sub.add_parser("init-secret", help="Tạo SECRET_KEY riêng trong .env")
    sub.add_parser("set-mail", help="Nhập Gmail và mật khẩu ứng dụng để gửi mã")
    sub.add_parser("test-mail", help="Gửi thử email").add_argument("email")
    args = parser.parse_args(argv)

    if args.cmd == "init-secret":
        return _init_secret()
    if args.cmd == "set-mail":
        return _set_mail()
    if args.cmd == "test-mail":
        return _test_mail(args.email)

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
