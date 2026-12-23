from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.sessions import SessionMiddleware

from app.api.v1.activities import router as activities_router
from app.api.v1.auth import router as auth_router
from app.api.v1.locations import router as locations_router
from app.api.v1.planner_extensions import router as planner_extensions_router
from app.api.v1.trips import router as trips_router
from app.core.config import settings

app = FastAPI(
    title=settings.APP_NAME,
    version="0.2.0",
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
app.include_router(locations_router, prefix="/api/v1")
app.include_router(trips_router, prefix="/api/v1")
app.include_router(activities_router, prefix="/api/v1")
app.include_router(planner_extensions_router, prefix="/api/v1")


@app.get("/api/v1/health", tags=["Health"])
def health_check() -> dict[str, str]:
    """Simple healthcheck endpoint for container orchestration."""
    return {"status": "ok"}
