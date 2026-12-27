from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


GOOGLE_NOT_CONFIGURED_MESSAGE = (
    "Google Login is not configured. Please set GOOGLE_CLIENT_ID, "
    "GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI in your backend "
    "environment configuration to enable this feature."
)

GEMINI_NOT_CONFIGURED_MESSAGE = (
    "Gemini API is not configured. Please set GEMINI_API_KEY in your backend "
    "environment configuration (src/.env) to enable AI trip analysis."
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

    GEMINI_API_KEY: str | None = None
    GEMINI_MODEL: str = "gemini-flash-lite-latest"

    ENABLE_SCHEDULER: bool = True

    @property
    def gemini_enabled(self) -> bool:
        """Return True when GEMINI_API_KEY is configured."""
        return bool(self.GEMINI_API_KEY and self.GEMINI_API_KEY.strip())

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


settings = Settings()
