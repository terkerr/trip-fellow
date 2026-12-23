from datetime import UTC, datetime, timedelta
import uuid

from authlib.integrations.starlette_client import OAuth, OAuthError
from fastapi import APIRouter, Body, Depends, HTTPException, Request, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import GOOGLE_NOT_CONFIGURED_MESSAGE, settings
from app.core.database import get_db
from app.core.security import (
    as_utc,
    create_access_token,
    decode_access_token,
    generate_otp_code,
    hash_otp_code,
    hash_password,
    verify_otp_code,
    verify_password,
)
from app.models.auth import AuthSession, OtpToken
from app.models.trip import Trip, TripMember
from app.models.user import User
from app.schemas.auth import (
    AuthProvidersResponse,
    AuthSessionResponse,
    ChangePasswordRequest,
    DeleteAccountRequest,
    DeletionGuardResponse,
    ForgotPasswordRequest,
    LoginRequest,
    LogoutRequest,
    MessageResponse,
    OtpActionResponse,
    RegisterRequest,
    RegisterResponse,
    ResendOtpRequest,
    ResetPasswordRequest,
    UserResponse,
    UserUpdateRequest,
    VerifyOtpRequest,
)
from app.services.email import send_otp_email

router = APIRouter(prefix="/auth", tags=["Authentication"])

oauth = OAuth()
if settings.google_oauth_enabled:  # pragma: no cover
    oauth.register(
        name="google",
        client_id=settings.GOOGLE_CLIENT_ID,
        client_secret=settings.GOOGLE_CLIENT_SECRET,
        server_metadata_url="https://accounts.google.com/.well-known/openid-configuration",
        client_kwargs={"scope": "openid email profile"},
    )


def _create_session_and_set_cookie(
    db: Session,
    request: Request,
    response: Response,
    user: User,
) -> AuthSession:
    """Persist an AuthSession row and attach the signed HTTP-only JWT cookie."""
    now = datetime.now(UTC)
    expires_at = now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    user_agent = (request.headers.get("user-agent") or "Unknown Device")[:512]
    session = AuthSession(
        user_id=user.user_id,
        user_agent=user_agent,
        expires_at=expires_at,
    )
    db.add(session)
    db.commit()
    db.refresh(session)

    token = create_access_token(
        subject=str(user.user_id),
        jti=str(session.session_id),
    )
    response.set_cookie(
        key=settings.COOKIE_NAME,
        value=token,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
    )
    return session


def _clear_auth_cookie(response: Response) -> None:
    """Remove the HTTP-only session cookie from the response."""
    response.delete_cookie(
        key=settings.COOKIE_NAME,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        path="/",
    )


def _issue_otp(
    db: Session,
    user: User,
    purpose: str,
) -> tuple[OtpToken, str | None]:
    """Invalidate prior unconsumed OTPs for the purpose, issue a new 6-digit OTP, and deliver it."""
    now = datetime.now(UTC)
    prior_tokens = db.scalars(
        select(OtpToken).where(
            OtpToken.user_id == user.user_id,
            OtpToken.purpose == purpose,
            OtpToken.consumed_at.is_(None),
        )
    ).all()
    for token in prior_tokens:
        token.consumed_at = now

    raw_code = generate_otp_code()
    otp = OtpToken(
        user_id=user.user_id,
        email=user.email,
        code_hash=hash_otp_code(raw_code, f"{user.email}:{purpose}"),
        purpose=purpose,
        expires_at=now + timedelta(minutes=settings.OTP_EXPIRE_MINUTES),
        attempts=0,
    )
    db.add(otp)
    db.commit()
    db.refresh(otp)

    delivery = send_otp_email(user.email, raw_code, purpose)
    return otp, delivery.dev_otp


def _validate_and_consume_otp(
    db: Session,
    email: str,
    code: str,
    purpose: str,
) -> tuple[User, OtpToken]:
    """Validate an active 6-digit OTP with expiry, replay, and max-attempt guards."""
    user = db.scalar(
        select(User).where(User.email == email, User.deleted_at.is_(None))
    )
    if not user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired verification code.",
        )

    otp = db.scalar(
        select(OtpToken)
        .where(
            OtpToken.user_id == user.user_id,
            OtpToken.purpose == purpose,
            OtpToken.consumed_at.is_(None),
        )
        .order_by(OtpToken.created_at.desc())
    )
    if not otp:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No active verification code found. Please request a new code.",
        )

    now = datetime.now(UTC)
    if as_utc(otp.expires_at) <= now:
        otp.consumed_at = now
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Verification code has expired. Please request a new code.",
        )

    if otp.attempts >= settings.OTP_MAX_ATTEMPTS:
        otp.consumed_at = now
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Maximum verification attempts exceeded. Please request a new code.",
        )

    if not verify_otp_code(code, f"{user.email}:{purpose}", otp.code_hash):
        otp.attempts += 1
        if otp.attempts >= settings.OTP_MAX_ATTEMPTS:
            otp.consumed_at = now
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Maximum verification attempts exceeded. Please request a new code.",
            )
        db.commit()
        remaining = settings.OTP_MAX_ATTEMPTS - otp.attempts
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid verification code. {remaining} attempt(s) remaining.",
        )

    otp.consumed_at = now
    return user, otp


def _revoke_user_sessions(
    db: Session,
    user_id: uuid.UUID,
    *,
    exclude_session_id: uuid.UUID | None = None,
) -> int:
    """Revoke all active AuthSession rows for a user, optionally keeping one session."""
    now = datetime.now(UTC)
    query = select(AuthSession).where(
        AuthSession.user_id == user_id,
        AuthSession.revoked_at.is_(None),
    )
    if exclude_session_id is not None:
        query = query.where(AuthSession.session_id != exclude_session_id)

    sessions = db.scalars(query).all()
    for sess in sessions:
        sess.revoked_at = now
    return len(sessions)


def _find_blocking_leader_trips(db: Session, user_id: uuid.UUID) -> list[dict[str, str]]:
    """Return active multi-member trips where user_id is the sole Trip Leader."""
    leader_memberships = db.scalars(
        select(TripMember).where(
            TripMember.user_id == user_id,
            TripMember.role == "leader",
        )
    ).all()
    blocking: list[dict[str, str]] = []
    for membership in leader_memberships:
        total_members = db.scalar(
            select(func.count()).select_from(TripMember).where(
                TripMember.trip_id == membership.trip_id
            )
        ) or 0
        if total_members <= 1:
            continue
        other_leaders = db.scalar(
            select(func.count()).select_from(TripMember).where(
                TripMember.trip_id == membership.trip_id,
                TripMember.role == "leader",
                TripMember.user_id != user_id,
            )
        ) or 0
        if other_leaders == 0:
            trip = db.get(Trip, membership.trip_id)
            if trip:
                blocking.append(
                    {
                        "trip_id": str(trip.trip_id),
                        "trip_code": trip.trip_code,
                        "title": trip.title,
                    }
                )
    return blocking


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
    response_model=RegisterResponse,
    status_code=status.HTTP_201_CREATED,
)
def register(
    payload: RegisterRequest,
    db: Session = Depends(get_db),
) -> RegisterResponse:
    """Register a new unverified user and dispatch a 6-digit email verification OTP."""
    existing_user = db.scalar(
        select(User).where(User.email == payload.email, User.deleted_at.is_(None))
    )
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
        is_verified=False,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    _, dev_otp = _issue_otp(db, user, "verify_email")
    return RegisterResponse(
        user=UserResponse.model_validate(user),
        requires_verification=True,
        message="Account created. Enter the 6-digit verification code sent to your email.",
        otp_expires_in_seconds=settings.OTP_EXPIRE_MINUTES * 60,
        dev_otp=dev_otp,
    )


@router.post("/verify-otp", response_model=UserResponse)
def verify_registration_otp(
    payload: VerifyOtpRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> User:
    """Verify a 6-digit email activation OTP, mark user verified, and start a session."""
    user, _ = _validate_and_consume_otp(db, payload.email, payload.code, "verify_email")
    user.is_verified = True
    db.commit()
    db.refresh(user)

    _create_session_and_set_cookie(db, request, response, user)
    return user


@router.post("/resend-otp", response_model=OtpActionResponse)
def resend_otp(
    payload: ResendOtpRequest,
    db: Session = Depends(get_db),
) -> OtpActionResponse:
    """Generate and deliver a fresh 6-digit OTP for email activation or password recovery."""
    user = db.scalar(
        select(User).where(User.email == payload.email, User.deleted_at.is_(None))
    )
    if not user:
        return OtpActionResponse(
            message="If an eligible account exists for that email, a new 6-digit code has been sent.",
            otp_expires_in_seconds=settings.OTP_EXPIRE_MINUTES * 60,
            dev_otp=None,
        )

    if payload.purpose == "verify_email" and user.is_verified:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Account email is already verified.",
        )

    _, dev_otp = _issue_otp(db, user, payload.purpose)
    return OtpActionResponse(
        message="A new 6-digit verification code has been sent to your email.",
        otp_expires_in_seconds=settings.OTP_EXPIRE_MINUTES * 60,
        dev_otp=dev_otp,
    )


@router.post("/login", response_model=UserResponse)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> User:
    """Authenticate a verified user with email and password and issue a tracked session."""
    user = db.scalar(
        select(User).where(User.email == payload.email, User.deleted_at.is_(None))
    )
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password. Please check your details and try again.",
        )

    if not user.is_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Please verify your email address with the 6-digit OTP before signing in.",
        )

    _create_session_and_set_cookie(db, request, response, user)
    return user


@router.post("/forgot-password", response_model=OtpActionResponse)
def forgot_password(
    payload: ForgotPasswordRequest,
    db: Session = Depends(get_db),
) -> OtpActionResponse:
    """Initiate password recovery by issuing a 6-digit OTP without enumerating emails."""
    generic_msg = (
        "If an account exists for that email, a 6-digit recovery code has been sent."
    )
    user = db.scalar(
        select(User).where(User.email == payload.email, User.deleted_at.is_(None))
    )
    if not user:
        return OtpActionResponse(
            message=generic_msg,
            otp_expires_in_seconds=settings.OTP_EXPIRE_MINUTES * 60,
            dev_otp=None,
        )

    _, dev_otp = _issue_otp(db, user, "reset_password")
    return OtpActionResponse(
        message=generic_msg,
        otp_expires_in_seconds=settings.OTP_EXPIRE_MINUTES * 60,
        dev_otp=dev_otp,
    )


@router.post("/reset-password", response_model=MessageResponse)
def reset_password(
    payload: ResetPasswordRequest,
    response: Response,
    db: Session = Depends(get_db),
) -> MessageResponse:
    """Verify recovery OTP, update Argon2 password hash, and revoke all active sessions."""
    user, _ = _validate_and_consume_otp(
        db,
        payload.email,
        payload.code,
        "reset_password",
    )
    user.password_hash = hash_password(payload.new_password)
    user.is_verified = True
    _revoke_user_sessions(db, user.user_id)
    db.commit()

    _clear_auth_cookie(response)
    return MessageResponse(
        message="Password reset successfully. Please sign in with your new password."
    )


@router.post("/logout", response_model=MessageResponse)
def logout(
    request: Request,
    response: Response,
    payload: LogoutRequest | None = Body(default=None),
    db: Session = Depends(get_db),
) -> MessageResponse:
    """Revoke current or all active sessions for the caller and clear the auth cookie."""
    scope = payload.scope if payload else "current"
    token = request.cookies.get(settings.COOKIE_NAME)
    if token:
        decoded = decode_access_token(token)
        if decoded and "sub" in decoded and "jti" in decoded:
            try:
                user_id = uuid.UUID(str(decoded["sub"]))
                session_id = uuid.UUID(str(decoded["jti"]))
            except ValueError:
                user_id = None
                session_id = None

            if user_id and session_id:
                if scope == "all":
                    _revoke_user_sessions(db, user_id)
                else:
                    sess = db.get(AuthSession, session_id)
                    if sess and sess.user_id == user_id and sess.revoked_at is None:
                        sess.revoked_at = datetime.now(UTC)
                db.commit()

    _clear_auth_cookie(response)
    if scope == "all":
        return MessageResponse(message="Signed out from all active devices.")
    return MessageResponse(message="Signed out successfully.")


@router.get("/sessions", response_model=list[AuthSessionResponse])
def list_active_sessions(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[AuthSessionResponse]:
    """List currently active non-revoked sessions for the authenticated user."""
    now = datetime.now(UTC)
    current_sid = getattr(request.state, "session_id", None)
    rows = db.scalars(
        select(AuthSession)
        .where(
            AuthSession.user_id == current_user.user_id,
            AuthSession.revoked_at.is_(None),
        )
        .order_by(AuthSession.created_at.desc())
    ).all()
    active = [s for s in rows if as_utc(s.expires_at) > now]
    return [
        AuthSessionResponse(
            session_id=s.session_id,
            user_agent=s.user_agent,
            created_at=s.created_at,
            expires_at=s.expires_at,
            is_current=(s.session_id == current_sid),
        )
        for s in active
    ]


@router.get("/me", response_model=UserResponse)
def read_current_user(current_user: User = Depends(get_current_user)) -> User:
    """Return the currently authenticated user's profile."""
    return current_user


@router.patch("/me", response_model=UserResponse)
def update_current_user(
    payload: UserUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> User:
    """Update authenticated user profile attributes and preferences."""
    updates = payload.model_dump(exclude_unset=True)
    if "full_name" in updates and updates["full_name"] is not None:
        current_user.full_name = updates["full_name"]
    if "avatar_url" in updates:
        current_user.avatar_url = updates["avatar_url"]
    if "bio" in updates:
        current_user.bio = updates["bio"]
    if "travel_preferences" in updates:
        current_user.travel_preferences = updates["travel_preferences"]
    if "notification_preferences" in updates:
        current_user.notification_preferences = updates["notification_preferences"]

    db.commit()
    db.refresh(current_user)
    return current_user


@router.post("/change-password", response_model=MessageResponse)
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MessageResponse:
    """Change the authenticated user's password and revoke other device sessions."""
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )

    current_user.password_hash = hash_password(payload.new_password)
    current_sid = getattr(request.state, "session_id", None)
    _revoke_user_sessions(db, current_user.user_id, exclude_session_id=current_sid)
    db.commit()
    return MessageResponse(message="Password updated successfully.")


@router.get("/me/deletion-check", response_model=DeletionGuardResponse)
def check_account_deletion_guard(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DeletionGuardResponse:
    """Check whether any active multi-member trips block account deletion."""
    blocking = _find_blocking_leader_trips(db, current_user.user_id)
    return DeletionGuardResponse(
        can_delete=(len(blocking) == 0),
        blocking_trips=blocking,
    )


@router.delete("/me", response_model=MessageResponse)
def delete_current_user(
    response: Response,
    payload: DeleteAccountRequest = Body(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MessageResponse:
    """Re-authenticate, enforce shared-trip leader guard, revoke sessions, and anonymize PII."""
    if current_user.password_hash and not verify_password(
        payload.password, current_user.password_hash
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect password. Account deletion cancelled.",
        )

    blocking_trips = _find_blocking_leader_trips(db, current_user.user_id)
    if blocking_trips:
        titles = ", ".join(t["title"] for t in blocking_trips)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Cannot delete account while leading active shared trip(s): "
                f"{titles}. Transfer Trip Leader ownership first."
            ),
        )

    # Cascade-delete solo trips owned solely by this user
    memberships = db.scalars(
        select(TripMember).where(TripMember.user_id == current_user.user_id)
    ).all()
    for membership in memberships:
        member_count = db.scalar(
            select(func.count()).select_from(TripMember).where(
                TripMember.trip_id == membership.trip_id
            )
        ) or 0
        if member_count == 1:
            trip = db.get(Trip, membership.trip_id)
            if trip:
                db.delete(trip)
        else:
            db.delete(membership)

    now = datetime.now(UTC)
    _revoke_user_sessions(db, current_user.user_id)

    unconsumed_otps = db.scalars(
        select(OtpToken).where(
            OtpToken.user_id == current_user.user_id,
            OtpToken.consumed_at.is_(None),
        )
    ).all()
    for otp in unconsumed_otps:
        otp.consumed_at = now

    # Anonymize PII while retaining UUID for historical shared audit references
    current_user.email = f"deleted-{current_user.user_id}@anonymized.tripfellow.local"
    current_user.full_name = "Former Traveler"
    current_user.password_hash = None
    current_user.avatar_url = None
    current_user.bio = None
    current_user.travel_preferences = None
    current_user.notification_preferences = None
    current_user.is_verified = False
    current_user.deleted_at = now

    db.commit()
    _clear_auth_cookie(response)
    return MessageResponse(message="Your account has been permanently deleted.")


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
    """Handle Google OAuth callback, create/update user, and set tracked session cookie."""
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

    user = db.scalar(
        select(User).where(User.email == email, User.deleted_at.is_(None))
    )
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

    redirect = RedirectResponse(
        url=f"{frontend_base}/dashboard",
        status_code=status.HTTP_302_FOUND,
    )
    _create_session_and_set_cookie(db, request, redirect, user)
    return redirect
