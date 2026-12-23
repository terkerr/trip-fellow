from app.models.activity import Activity, ActivityComment
from app.models.auth import AuthSession, OtpToken
from app.models.location import Location
from app.models.planner import AiPromptLog, WeatherAlert
from app.models.trip import Trip, TripMember
from app.models.user import User

__all__ = [
    "Activity",
    "ActivityComment",
    "AiPromptLog",
    "AuthSession",
    "Location",
    "OtpToken",
    "Trip",
    "TripMember",
    "User",
    "WeatherAlert",
]
