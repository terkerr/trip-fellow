from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.sessions import SessionMiddleware

from app.api.v1.activities import router as activities_router
from app.api.v1.ai import router as ai_router
from app.api.v1.auth import router as auth_router
from app.api.v1.expenses import router as expenses_router
from app.api.v1.locations import router as locations_router
from app.api.v1.notifications import router as notifications_router
from app.api.v1.trips import router as trips_router
from app.core.config import settings
from app.services.weather.scheduler import (
    start_weather_scheduler,
    stop_weather_scheduler,
)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Start background weather scheduler on app startup and stop on shutdown."""
    if settings.ENABLE_SCHEDULER:
        start_weather_scheduler()
    try:
        yield
    finally:
        if settings.ENABLE_SCHEDULER:
            stop_weather_scheduler()


app = FastAPI(
    title=settings.APP_NAME,
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    SessionMiddleware,
    secret_key=settings.SECRET_KEY,
    same_site=settings.COOKIE_SAMESITE,
    https_only=settings.COOKIE_SECURE,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router, prefix="/api/v1")
app.include_router(ai_router, prefix="/api/v1")
app.include_router(locations_router, prefix="/api/v1")
app.include_router(trips_router, prefix="/api/v1")
app.include_router(activities_router, prefix="/api/v1")
app.include_router(expenses_router, prefix="/api/v1")
app.include_router(notifications_router, prefix="/api/v1")


@app.get("/api/v1/health", tags=["Health"])
def health_check() -> dict[str, str]:
    """Simple healthcheck endpoint for container orchestration."""
    return {"status": "ok"}
