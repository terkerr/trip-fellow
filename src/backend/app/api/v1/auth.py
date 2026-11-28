from authlib.integrations.starlette_client import OAuth, OAuthError
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import GOOGLE_NOT_CONFIGURED_MESSAGE, settings
from app.core.database import get_db
from app.core.security import create_access_token, hash_password, verify_password
from app.models.user import User
from app.schemas.auth import (
    AuthProvidersResponse,
    LoginRequest,
    MessageResponse,
    RegisterRequest,
    UserResponse,
)

router = APIRouter(prefix="/auth", tags=["Authentication"])

oauth = OAuth()
if settings.google_oauth_enabled:
    oauth.register(
        name="google",
        client_id=settings.GOOGLE_CLIENT_ID,
        client_secret=settings.GOOGLE_CLIENT_SECRET,
        server_metadata_url="https://accounts.google.com/.well-known/openid-configuration",
        client_kwargs={"scope": "openid email profile"},
    )


def _set_auth_cookie(response: Response, user: User) -> None:
    """Attach the signed HTTP-only session cookie to the response."""
    token = create_access_token(subject=str(user.user_id))
    response.set_cookie(
        key=settings.COOKIE_NAME,
        value=token,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
    )


def _clear_auth_cookie(response: Response) -> None:
    """Remove the HTTP-only session cookie from the response."""
    response.delete_cookie(
        key=settings.COOKIE_NAME,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        path="/",
    )


@router.get("/providers", response_model=AuthProvidersResponse)
def get_auth_providers() -> AuthProvidersResponse:
    """Return available authentication providers without exposing secrets."""
    google_enabled = settings.google_oauth_enabled
    return AuthProvidersResponse(
        email=True,
        google=google_enabled,
        google_message=None if google_enabled else GOOGLE_NOT_CONFIGURED_MESSAGE,
    )


@router.post(
    "/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
)
def register(
    payload: RegisterRequest,
    response: Response,
    db: Session = Depends(get_db),
) -> User:
    """Register a new user with email and Argon2-hashed password."""
    existing_user = db.scalar(select(User).where(User.email == payload.email))
    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account already exists with this email.",
        )

    user = User(
        email=payload.email,
        full_name=payload.full_name,
        password_hash=hash_password(payload.password),
        auth_provider="local",
        is_verified=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    _set_auth_cookie(response, user)
    return user


@router.post("/login", response_model=UserResponse)
def login(
    payload: LoginRequest,
    response: Response,
    db: Session = Depends(get_db),
) -> User:
    """Authenticate an existing user with email and password."""
    user = db.scalar(select(User).where(User.email == payload.email))
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password. Please check your details and try again.",
        )

    _set_auth_cookie(response, user)
    return user


@router.post("/logout", response_model=MessageResponse)
def logout(response: Response) -> MessageResponse:
    """Clear the authenticated session cookie."""
    _clear_auth_cookie(response)
    return MessageResponse(message="Signed out successfully.")


@router.get("/me", response_model=UserResponse)
def read_current_user(current_user: User = Depends(get_current_user)) -> User:
    """Return the currently authenticated user's profile."""
    return current_user


@router.get("/google/login")
async def google_login(request: Request):
    """Redirect to Google OAuth consent screen if configured."""
    if not settings.google_oauth_enabled:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=GOOGLE_NOT_CONFIGURED_MESSAGE,
        )
    return await oauth.google.authorize_redirect(request, settings.GOOGLE_REDIRECT_URI)


@router.get("/google/callback")
async def google_callback(
    request: Request,
    db: Session = Depends(get_db),
):
    """Handle Google OAuth callback, create/update user, and set session cookie."""
    if not settings.google_oauth_enabled:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=GOOGLE_NOT_CONFIGURED_MESSAGE,
        )

    frontend_base = settings.FRONTEND_URL.rstrip("/")
    try:
        token = await oauth.google.authorize_access_token(request)
    except OAuthError:
        return RedirectResponse(url=f"{frontend_base}/login?error=google_oauth_failed")

    userinfo = token.get("userinfo")
    if not userinfo:
        try:
            userinfo = await oauth.google.userinfo(token=token)
        except OAuthError:
            return RedirectResponse(url=f"{frontend_base}/login?error=google_oauth_failed")

    email = str(userinfo.get("email", "")).strip().lower()
    if not email:
        return RedirectResponse(url=f"{frontend_base}/login?error=google_email_missing")

    full_name = str(userinfo.get("name") or email.split("@")[0]).strip()
    avatar_url = userinfo.get("picture")

    user = db.scalar(select(User).where(User.email == email))
    if not user:
        user = User(
            email=email,
            full_name=full_name,
            avatar_url=avatar_url,
            password_hash=None,
            auth_provider="google",
            is_verified=bool(userinfo.get("email_verified", True)),
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    else:
        updated = False
        if avatar_url and not user.avatar_url:
            user.avatar_url = avatar_url
            updated = True
        if not user.is_verified and userinfo.get("email_verified"):
            user.is_verified = True
            updated = True
        if updated:
            db.commit()
            db.refresh(user)

    redirect = RedirectResponse(url=f"{frontend_base}/dashboard", status_code=status.HTTP_302_FOUND)
    _set_auth_cookie(redirect, user)
    return redirect
