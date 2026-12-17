"""Gửi email qua SMTP (Gmail, Brevo, Resend... đều được). Chưa cấu hình SMTP thì in ra cửa sổ server để thử trên máy."""
from __future__ import annotations

import logging
import smtplib
import ssl
from email.message import EmailMessage

from app.config import get_settings
from app.services.errors import GameError

logger = logging.getLogger("game.mail")
TIMEOUT = 10  # giây
_WHAT = {"register": "tạo tài khoản", "login": "đăng nhập", "link": "liên kết email với tài khoản"}


def send(to: str, subject: str, text: str, html: str) -> None:
    cfg = get_settings()
    if not cfg.smtp_host:
        logger.warning("Chưa cấu hình SMTP, email không được gửi đi.\nTới: %s\n%s\n%s", to, subject, text)
        return
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = cfg.mail_from or cfg.smtp_username, to, subject
    msg.set_content(text)
    msg.add_alternative(html, subtype="html")
    tls = ssl.create_default_context()
    try:
        if cfg.smtp_port == 465:
            server = smtplib.SMTP_SSL(cfg.smtp_host, cfg.smtp_port, timeout=TIMEOUT, context=tls)
        else:
            server = smtplib.SMTP(cfg.smtp_host, cfg.smtp_port, timeout=TIMEOUT)
        with server:
            if cfg.smtp_port != 465:
                server.starttls(context=tls)
            if cfg.smtp_username:
                server.login(cfg.smtp_username, cfg.smtp_password)
            server.send_message(msg)
    except (OSError, smtplib.SMTPException) as exc:
        # Chỉ ghi loại lỗi: nội dung lỗi SMTP có thể chứa địa chỉ người nhận
        logger.error("Gửi email thất bại: %s (mã %s)", type(exc).__name__, getattr(exc, "smtp_code", "-"))
        raise GameError("MAIL_FAILED", "Chưa gửi được email. Kiểm tra lại địa chỉ hoặc thử lại sau ít phút nhé.", 503) from exc


def _layout(body: str) -> str:
    return ('<div style="font-family:Arial,sans-serif;max-width:440px;margin:0 auto;padding:24px;background:#fff5f9;'
            'border-radius:16px;color:#4b3350"><h2 style="color:#e2627f;margin:0 0 12px">Đảo Kẹo Bông</h2>' + body + "</div>")


def send_code(to: str, code: str, username: str, minutes: int, purpose: str) -> None:
    """username chỉ gồm chữ, số, gạch dưới nên chèn thẳng vào HTML được."""
    what = _WHAT[purpose]
    ignore = "Nếu không phải bạn yêu cầu thì bỏ qua email này" + (" và nên đổi mật khẩu." if purpose == "login" else ".")
    text = f"Chào {username},\n\nMã xác minh để {what} là: {code}\nMã dùng được trong {minutes} phút.\n\nĐừng đưa mã này cho ai. {ignore}"
    html = _layout(
        f"<p>Chào <b>{username}</b>, mã xác minh để {what} là:</p>"
        f'<p style="font-size:34px;font-weight:bold;letter-spacing:8px;margin:16px 0">{code}</p>'
        f'<p>Mã dùng được trong {minutes} phút.</p><p style="font-size:13px;color:#7a6a86">Đừng đưa mã này cho ai. {ignore}</p>')
    send(to, f"{code} là mã xác minh Đảo Kẹo Bông", text, html)


def send_already_used(to: str, owner: str) -> None:
    """Có người dùng email này để đăng ký nhưng nó đã có chủ: chỉ chủ email biết, màn hình bên kia không tiết lộ gì."""
    text = f"Email này đã gắn với tài khoản {owner} nên không gắn thêm tài khoản khác được. Nếu không phải bạn yêu cầu thì bỏ qua email này."
    send(to, "Email của bạn đã có tài khoản Đảo Kẹo Bông", text, _layout(f"<p>{text}</p>"))
