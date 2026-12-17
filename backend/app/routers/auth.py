"""Router tài khoản: đăng ký, đăng nhập, thông tin phiên."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import User
from app.routers.deps import get_current_user, rate_limit_ip
from app.schemas.auth import (
    ChallengeEmailRequest,
    ChallengeRequest,
    ChallengeResponse,
    LoginRequest,
    RegisterRequest,
    TokenResponse,
    UserOut,
    VerifyRequest,
)
from app.services import auth_service, verify_service
from app.services.security import create_access_token

router = APIRouter(prefix="/auth", tags=["Tài khoản"])


def _token_response(user: User, device_token: str | None = None) -> TokenResponse:
    token, expires_in = create_access_token(user.id, user.token_version)
    return TokenResponse(
        access_token=token,
        expires_in=expires_in,
        user=UserOut(id=user.id, username=user.username, has_character=user.character is not None, is_admin=user.is_admin),
        device_token=device_token,
    )


def _challenge(view: dict[str, Any]) -> ChallengeResponse:
    return ChallengeResponse.model_validate({"challenge": view})


@router.get("/config")
def config() -> dict[str, bool]:
    """Màn đăng nhập cần biết có phải hỏi email không."""
    return {"ok": True, "email_verification": get_settings().verify_email}


@router.post(
    "/register",
    response_model=TokenResponse | ChallengeResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit_ip("auth"))],
)
def register(body: RegisterRequest, db: Session = Depends(get_db)) -> TokenResponse | ChallengeResponse:
    """Bật xác minh email thì tài khoản chỉ được tạo sau khi nhập đúng mã ở /auth/verify."""
    if get_settings().verify_email:
        return _challenge(verify_service.start_register(db, body.username, body.password, body.email))
    user = auth_service.register(db, body.username, body.password)
    return _token_response(user)


@router.post("/login", response_model=TokenResponse | ChallengeResponse, dependencies=[Depends(rate_limit_ip("auth"))])
def login(body: LoginRequest, db: Session = Depends(get_db)) -> TokenResponse | ChallengeResponse:
    user = auth_service.authenticate(db, body.username, body.password)
    if get_settings().verify_email and (waiting := verify_service.start_login(db, user, body.device_token)):
        return _challenge(waiting)
    return _token_response(user)


@router.post("/verify", response_model=TokenResponse, dependencies=[Depends(rate_limit_ip("verify"))])
def verify(body: VerifyRequest, db: Session = Depends(get_db)) -> TokenResponse:
    user, device_token = verify_service.confirm(db, body.challenge, body.code)
    return _token_response(user, device_token)


@router.post("/verify/email", response_model=ChallengeResponse, dependencies=[Depends(rate_limit_ip("auth"))])
def verify_email(body: ChallengeEmailRequest, db: Session = Depends(get_db)) -> ChallengeResponse:
    """Tài khoản cũ chưa có email: đặt email rồi nhận mã."""
    return _challenge(verify_service.set_email(db, body.challenge, body.email))


@router.post("/verify/resend", response_model=ChallengeResponse, dependencies=[Depends(rate_limit_ip("auth"))])
def verify_resend(body: ChallengeRequest, db: Session = Depends(get_db)) -> ChallengeResponse:
    return _challenge(verify_service.resend(db, body.challenge))


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)) -> UserOut:
    return UserOut(id=user.id, username=user.username, has_character=user.character is not None, is_admin=user.is_admin)


@router.post("/logout")
def logout(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict[str, object]:
    """Đăng xuất và thu hồi mọi phiên đăng nhập của tài khoản (kể cả WebSocket đang mở)."""
    auth_service.logout_everywhere(db, user)
    from app.websocket.hub import hub

    hub.kick_character_of_user(user.id)
    return {"ok": True, "message": "Đã đăng xuất khỏi mọi thiết bị."}
