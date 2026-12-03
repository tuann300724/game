"""Router tài khoản: đăng ký, đăng nhập, thông tin phiên."""
from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routers.deps import get_current_user, rate_limit_ip
from app.schemas.auth import LoginRequest, RegisterRequest, TokenResponse, UserOut
from app.services import auth_service
from app.services.security import create_access_token

router = APIRouter(prefix="/auth", tags=["Tài khoản"])


def _token_response(user: User) -> TokenResponse:
    token, expires_in = create_access_token(user.id, user.token_version)
    return TokenResponse(
        access_token=token,
        expires_in=expires_in,
        user=UserOut(id=user.id, username=user.username, has_character=user.character is not None, is_admin=user.is_admin),
    )


@router.post(
    "/register",
    response_model=TokenResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit_ip("auth"))],
)
def register(body: RegisterRequest, db: Session = Depends(get_db)) -> TokenResponse:
    user = auth_service.register(db, body.username, body.password)
    return _token_response(user)


@router.post("/login", response_model=TokenResponse, dependencies=[Depends(rate_limit_ip("auth"))])
def login(body: LoginRequest, db: Session = Depends(get_db)) -> TokenResponse:
    user = auth_service.authenticate(db, body.username, body.password)
    return _token_response(user)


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
