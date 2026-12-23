from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


GOOGLE_NOT_CONFIGURED_MESSAGE = (
    "Google Login is not configured. Please set GOOGLE_CLIENT_ID, "
    "GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI in your backend "
    "environment configuration to enable this feature."
)


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "Trip Fellow API"
    APP_ENV: str = "development"
    DATABASE_URL: str = "postgresql+psycopg://tripfellow:tripfellow@db:5432/tripfellow"

    SECRET_KEY: str = "dev-secret-key-change-in-production-min-32-chars"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7  # 7 days

    OTP_EXPIRE_MINUTES: int = 10
    OTP_MAX_ATTEMPTS: int = 5

    COOKIE_NAME: str = "tripfellow_session"
    COOKIE_SECURE: bool = False
    COOKIE_SAMESITE: Literal["lax", "strict", "none"] = "lax"

    FRONTEND_URL: str = "http://localhost:5173"
    CORS_ORIGINS: list[str] = [
        "http://localhost:5173",
        "http://localhost:8443",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:8443",
    ]

    GOOGLE_CLIENT_ID: str | None = None
    GOOGLE_CLIENT_SECRET: str | None = None
    GOOGLE_REDIRECT_URI: str | None = None

    SMTP_HOST: str | None = None
    SMTP_PORT: int = 587
    SMTP_USER: str | None = None
    SMTP_PASSWORD: str | None = None
    SMTP_FROM: str = "no-reply@tripfellow.local"
    SMTP_USE_TLS: bool = True

    # Optional external planner APIs (deterministic fallbacks used when unset)
    MAPBOX_ACCESS_TOKEN: str | None = None
    OPENWEATHER_API_KEY: str | None = None
    LLM_API_KEY: str | None = None
    LLM_API_URL: str | None = None
    LLM_MODEL: str = "gpt-4o-mini"
    AI_DAILY_QUOTA_PER_USER: int = 20

    @property
    def google_oauth_enabled(self) -> bool:
        """Return True only when all required Google OAuth env vars are set."""
        return bool(
            self.GOOGLE_CLIENT_ID
            and self.GOOGLE_CLIENT_ID.strip()
            and self.GOOGLE_CLIENT_SECRET
            and self.GOOGLE_CLIENT_SECRET.strip()
            and self.GOOGLE_REDIRECT_URI
            and self.GOOGLE_REDIRECT_URI.strip()
        )

    @property
    def smtp_enabled(self) -> bool:
        """Return True when an SMTP host is configured for live email delivery."""
        return bool(self.SMTP_HOST and self.SMTP_HOST.strip())

    @property
    def expose_dev_otp(self) -> bool:
        """Return True in local/dev/test mode when SMTP is unconfigured."""
        return (not self.smtp_enabled) and self.APP_ENV.strip().lower() != "production"

    @property
    def openweather_enabled(self) -> bool:
        """Return True when OpenWeather API key is configured."""
        return bool(self.OPENWEATHER_API_KEY and self.OPENWEATHER_API_KEY.strip())

    @property
    def llm_enabled(self) -> bool:
        """Return True when an external LLM endpoint and API key are configured."""
        return bool(
            self.LLM_API_KEY
            and self.LLM_API_KEY.strip()
            and self.LLM_API_URL
            and self.LLM_API_URL.strip()
        )


settings = Settings()
