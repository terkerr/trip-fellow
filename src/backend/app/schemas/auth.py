import base64
import re
import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

MAX_AVATAR_BYTES = 5 * 1024 * 1024  # 5 MB
_OTP_PATTERN = re.compile(r"^\d{6}$")
_ALLOWED_DATA_IMAGE_PREFIXES = (
    "data:image/png;base64,",
    "data:image/jpeg;base64,",
    "data:image/jpg;base64,",
    "data:image/webp;base64,",
)


def _normalize_email(value: EmailStr) -> str:
    return str(value).strip().lower()


def _validate_otp_code(value: str) -> str:
    cleaned = value.strip()
    if not _OTP_PATTERN.match(cleaned):
        raise ValueError("Verification code must be exactly 6 digits.")
    return cleaned


class RegisterRequest(BaseModel):
    """Payload for email/password user registration."""

    full_name: str = Field(..., min_length=1, max_length=255)
    email: EmailStr
    password: str = Field(..., min_length=8, max_length=128)

    @field_validator("full_name")
    @classmethod
    def strip_full_name(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Full name cannot be empty.")
        return stripped

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return _normalize_email(value)


class LoginRequest(BaseModel):
    """Payload for email/password user login."""

    email: EmailStr
    password: str = Field(..., min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return _normalize_email(value)


class VerifyOtpRequest(BaseModel):
    """Payload to verify a 6-digit email activation OTP."""

    email: EmailStr
    code: str = Field(..., min_length=6, max_length=6)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return _normalize_email(value)

    @field_validator("code")
    @classmethod
    def validate_code(cls, value: str) -> str:
        return _validate_otp_code(value)


class ResendOtpRequest(BaseModel):
    """Payload to re-issue an OTP for email verification or password recovery."""

    email: EmailStr
    purpose: Literal["verify_email", "reset_password"] = "verify_email"

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return _normalize_email(value)


class ForgotPasswordRequest(BaseModel):
    """Payload to initiate password recovery via 6-digit email OTP."""

    email: EmailStr

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return _normalize_email(value)


class ResetPasswordRequest(BaseModel):
    """Payload to complete password recovery using a valid 6-digit OTP."""

    email: EmailStr
    code: str = Field(..., min_length=6, max_length=6)
    new_password: str = Field(..., min_length=8, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return _normalize_email(value)

    @field_validator("code")
    @classmethod
    def validate_code(cls, value: str) -> str:
        return _validate_otp_code(value)


class LogoutRequest(BaseModel):
    """Payload specifying whether logout applies to the current or all sessions."""

    scope: Literal["current", "all"] = "current"


class UserUpdateRequest(BaseModel):
    """Payload for PATCH /api/v1/auth/me profile and preference updates."""

    full_name: str | None = Field(default=None, min_length=1, max_length=255)
    avatar_url: str | None = None
    bio: str | None = Field(default=None, max_length=500)
    travel_preferences: dict[str, Any] | None = None
    notification_preferences: dict[str, Any] | None = None

    @field_validator("full_name")
    @classmethod
    def strip_optional_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        stripped = value.strip()
        if not stripped:
            raise ValueError("Full name cannot be empty.")
        return stripped

    @field_validator("bio")
    @classmethod
    def strip_optional_bio(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip()

    @field_validator("avatar_url")
    @classmethod
    def validate_avatar_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if cleaned.startswith(("http://", "https://", "/images/")):
            if len(cleaned) > 2048:
                raise ValueError("Avatar URL is too long.")
            return cleaned
        if cleaned.startswith("data:"):
            lower = cleaned.lower()
            if not lower.startswith(_ALLOWED_DATA_IMAGE_PREFIXES):
                raise ValueError("Avatar must be a PNG, JPEG, or WebP image.")
            b64_part = cleaned.split(",", 1)[1]
            try:
                decoded = base64.b64decode(b64_part, validate=True)
            except Exception as exc:
                raise ValueError("Invalid avatar image encoding.") from exc
            if len(decoded) > MAX_AVATAR_BYTES:
                raise ValueError("Avatar image must be 5 MB or smaller.")
            return cleaned
        raise ValueError("Avatar must be a valid image URL or PNG/JPEG/WebP data URI.")


class ChangePasswordRequest(BaseModel):
    """Payload for changing an authenticated user's password."""

    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)


class DeleteAccountRequest(BaseModel):
    """Payload requiring password re-authentication and explicit DELETE phrase."""

    password: str = Field(..., min_length=1, max_length=128)
    confirmation: str = Field(..., min_length=1, max_length=32)

    @field_validator("confirmation")
    @classmethod
    def validate_confirmation_phrase(cls, value: str) -> str:
        if value.strip() != "DELETE":
            raise ValueError('Type "DELETE" in uppercase to confirm account deletion.')
        return value.strip()


class UserResponse(BaseModel):
    """Public user profile returned to authenticated clients."""

    model_config = ConfigDict(from_attributes=True)

    user_id: uuid.UUID
    email: str
    full_name: str
    avatar_url: str | None = None
    bio: str | None = None
    travel_preferences: dict[str, Any] | None = None
    notification_preferences: dict[str, Any] | None = None
    auth_provider: str
    is_verified: bool
    created_at: datetime


class RegisterResponse(BaseModel):
    """Response returned when registration creates an unverified account with OTP."""

    user: UserResponse
    requires_verification: bool = True
    message: str
    otp_expires_in_seconds: int
    dev_otp: str | None = None


class OtpActionResponse(BaseModel):
    """Response for resend-otp and forgot-password endpoints."""

    message: str
    otp_expires_in_seconds: int
    dev_otp: str | None = None


class AuthSessionResponse(BaseModel):
    """Active session metadata displayed in the sign-out / security modal."""

    model_config = ConfigDict(from_attributes=True)

    session_id: uuid.UUID
    user_agent: str | None = None
    created_at: datetime
    expires_at: datetime
    is_current: bool = False


class AuthProvidersResponse(BaseModel):
    """Availability of authentication providers without exposing secrets."""

    email: bool = True
    google: bool
    google_message: str | None = None


class DeletionGuardResponse(BaseModel):
    """Summary of active multi-member trips blocking account deletion."""

    can_delete: bool
    blocking_trips: list[dict[str, str]]


class MessageResponse(BaseModel):
    """Generic status message response."""

    message: str
