"""AI Itinerary Generation service with rate limiting, logging, and catalog fallback (UC 2.15)."""

from __future__ import annotations

import json
import logging
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

import httpx
from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.v1.trips import infer_is_outdoor
from app.core.config import settings
from app.core.seed import resolve_city_meta
from app.models.location import Location
from app.models.planner import AiPromptLog
from app.models.trip import Trip
from app.models.user import User
from app.schemas.planner import (
    AiDraftActivity,
    AiGenerateRequest,
    AiGenerateResponse,
)

logger = logging.getLogger(__name__)

_TIME_SLOTS = [
    ("08:30", "10:30"),
    ("12:00", "13:30"),
    ("15:00", "17:00"),
    ("19:00", "20:30"),
]

_STYLE_PREFERRED_LABELS: dict[str, list[str]] = {
    "slow & local": ["cafe", "địa điểm tham quan", "quán ăn", "khu nghỉ dưỡng"],
    "culture & discovery": ["địa điểm tham quan", "quán ăn", "cafe", "địa điểm mua sắm"],
    "food & hidden gems": ["quán ăn", "cafe", "địa điểm tham quan", "địa điểm mua sắm"],
    "active & outdoors": ["công viên giải trí", "địa điểm tham quan", "khu nghỉ dưỡng", "quán ăn"],
}


def _check_daily_rate_limit(db: Session, user_id: uuid.UUID) -> int:
    """Count today's AI generations for user_id and raise 429 if quota exceeded."""
    since = datetime.now(UTC) - timedelta(hours=24)
    count = (
        db.scalar(
            select(func.count())
            .select_from(AiPromptLog)
            .where(
                AiPromptLog.user_id == user_id,
                AiPromptLog.status == "success",
                AiPromptLog.created_at >= since,
            )
        )
        or 0
    )
    return int(count)


def _call_external_llm(payload: AiGenerateRequest) -> list[dict[str, Any]]:
    """Call configured OpenAI-compatible LLM endpoint and parse JSON itinerary array."""
    system_prompt = (
        "You are Trip Fellow AI itinerary planner. Return strict JSON with key "
        "'items' containing objects with fields: day_index, start_time, end_time, "
        "title, location_name, category, estimated_cost, description, is_outdoor."
    )
    user_prompt = (
        f"Destination: {payload.destination}, Days: {payload.duration_days}, "
        f"Budget: {payload.budget}, Travel style: {payload.travel_style}. "
        f"Extra notes: {payload.prompt_text or 'Balanced local highlights.'}"
    )
    response = httpx.post(
        settings.LLM_API_URL or "",
        headers={
            "Authorization": f"Bearer {settings.LLM_API_KEY}",
            "Content-Type": "application/json",
        },
        json={
            "model": settings.LLM_MODEL,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        },
        timeout=12.0,
    )
    response.raise_for_status()
    data = response.json()
    content = data["choices"][0]["message"]["content"]
    parsed = json.loads(content)
    items = parsed.get("items")
    if not isinstance(items, list) or not items:
        raise ValueError("LLM response did not contain a non-empty items array.")
    return items


def _generate_from_catalog(
    db: Session,
    payload: AiGenerateRequest,
) -> list[AiDraftActivity]:
    """Deterministically build a multi-day itinerary from the 98 seeded locations."""
    city_meta = resolve_city_meta(payload.destination)
    city_slug = city_meta["city_slug"] if city_meta else None

    stmt = select(Location).where(Location.is_catalog.is_(True))
    if city_slug:
        stmt = stmt.where(Location.city_slug == city_slug)
    stmt = stmt.order_by(Location.rating.desc().nullslast(), Location.name.asc())
    candidates = list(db.scalars(stmt).all())

    if not candidates:
        candidates = list(
            db.scalars(
                select(Location)
                .where(Location.is_catalog.is_(True))
                .order_by(Location.rating.desc().nullslast(), Location.name.asc())
            ).all()
        )

    preferred_order = _STYLE_PREFERRED_LABELS.get(
        payload.travel_style.strip().lower(),
        ["địa điểm tham quan", "quán ăn", "cafe", "công viên giải trí"],
    )

    def _style_rank(loc: Location) -> tuple[int, float]:
        label_lower = loc.label.lower()
        idx = (
            preferred_order.index(label_lower)
            if label_lower in preferred_order
            else len(preferred_order)
        )
        return (idx, -(loc.rating or 0.0))

    sorted_places = sorted(candidates, key=_style_rank)

    # 3 curated stops per day, capped at 36 items total
    stops_per_day = 3 if payload.duration_days <= 7 else 2
    total_slots = min(payload.duration_days * stops_per_day, 36)

    per_activity_budget = (
        (payload.budget / Decimal(max(total_slots, 1))).quantize(Decimal("1"))
        if payload.budget > 0
        else Decimal("0")
    )

    items: list[AiDraftActivity] = []
    place_idx = 0
    running_cost = Decimal("0")

    for day_idx in range(payload.duration_days):
        for slot_idx in range(stops_per_day):
            if len(items) >= total_slots:
                break
            start_t, end_t = _TIME_SLOTS[slot_idx % len(_TIME_SLOTS)]
            # Keep total estimated cost <= target budget
            remaining_budget = max(Decimal("0"), payload.budget - running_cost)
            est_cost = min(per_activity_budget, remaining_budget)
            running_cost += est_cost

            if sorted_places:
                place = sorted_places[place_idx % len(sorted_places)]
                place_idx += 1
                items.append(
                    AiDraftActivity(
                        draft_id=f"ai-{day_idx}-{slot_idx}-{place.location_id.hex[:6]}",
                        day_index=day_idx,
                        start_time=start_t,
                        end_time=end_t,
                        title=place.name,
                        location_id=place.location_id if city_slug else None,
                        location_name=place.name if city_slug else payload.destination,
                        category=place.label,
                        estimated_cost=est_cost,
                        description=place.description
                        or f"Curated {payload.travel_style} stop in {payload.destination}.",
                        is_outdoor=infer_is_outdoor(place.label),
                    )
                )
            else:
                items.append(
                    AiDraftActivity(
                        draft_id=f"ai-{day_idx}-{slot_idx}",
                        day_index=day_idx,
                        start_time=start_t,
                        end_time=end_t,
                        title=f"{payload.destination} Highlight #{slot_idx + 1} (Day {day_idx + 1})",
                        location_id=None,
                        location_name=payload.destination,
                        category="địa điểm tham quan",
                        estimated_cost=est_cost,
                        description=f"Suggested {payload.travel_style} stop for {payload.destination}.",
                        is_outdoor=(slot_idx % 2 == 0),
                    )
                )

    return items


def generate_ai_itinerary(
    db: Session,
    trip: Trip,
    user: User,
    payload: AiGenerateRequest,
) -> AiGenerateResponse:
    """Validate rate limit, generate structured itinerary, and log into ai_prompt_logs."""
    used_today = _check_daily_rate_limit(db, user.user_id)
    if used_today >= settings.AI_DAILY_QUOTA_PER_USER:
        log_row = AiPromptLog(
            trip_id=trip.trip_id,
            user_id=user.user_id,
            destination=payload.destination,
            duration_days=payload.duration_days,
            budget=payload.budget,
            travel_style=payload.travel_style,
            prompt_text=payload.prompt_text or f"{payload.destination} ({payload.travel_style})",
            response_json={"error": "Daily AI generation quota exceeded"},
            status="rate_limited",
        )
        db.add(log_row)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                f"Daily AI generation limit ({settings.AI_DAILY_QUOTA_PER_USER} requests) "
                "reached. Please try again later."
            ),
        )

    provider = "catalog_planner"
    items: list[AiDraftActivity]

    if settings.llm_enabled:
        try:
            raw_items = _call_external_llm(payload)
            items = [
                AiDraftActivity(
                    draft_id=f"llm-{idx}-{uuid.uuid4().hex[:6]}",
                    day_index=min(max(int(entry.get("day_index", 0)), 0), payload.duration_days - 1),
                    start_time=str(entry.get("start_time", "09:00")),
                    end_time=entry.get("end_time"),
                    title=str(entry["title"]).strip(),
                    location_id=None,
                    location_name=entry.get("location_name") or payload.destination,
                    category=str(entry.get("category") or "địa điểm tham quan"),
                    estimated_cost=Decimal(str(entry.get("estimated_cost", 0))),
                    description=entry.get("description"),
                    is_outdoor=bool(entry.get("is_outdoor", False)),
                )
                for idx, entry in enumerate(raw_items)
            ]
            provider = f"llm:{settings.LLM_MODEL}"
        except Exception as exc:
            logger.warning("External LLM generation failed: %s", exc)
            err_log = AiPromptLog(
                trip_id=trip.trip_id,
                user_id=user.user_id,
                destination=payload.destination,
                duration_days=payload.duration_days,
                budget=payload.budget,
                travel_style=payload.travel_style,
                prompt_text=payload.prompt_text or f"{payload.destination} ({payload.travel_style})",
                response_json={"error": str(exc)},
                status="error",
            )
            db.add(err_log)
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="AI itinerary service failed to generate a valid draft. Please retry.",
            ) from exc
    else:
        items = _generate_from_catalog(db, payload)

    total_cost = sum((item.estimated_cost for item in items), Decimal("0.00"))
    summary = (
        f"Generated {len(items)} {payload.travel_style.lower()} stops across "
        f"{payload.duration_days} day(s) in {payload.destination}."
    )

    log_entry = AiPromptLog(
        trip_id=trip.trip_id,
        user_id=user.user_id,
        destination=payload.destination,
        duration_days=payload.duration_days,
        budget=payload.budget,
        travel_style=payload.travel_style,
        prompt_text=payload.prompt_text or f"{payload.destination} ({payload.travel_style})",
        response_json={
            "provider": provider,
            "summary": summary,
            "items": [item.model_dump(mode="json") for item in items],
        },
        status="success",
    )
    db.add(log_entry)
    db.commit()
    db.refresh(log_entry)

    return AiGenerateResponse(
        prompt_id=log_entry.prompt_id,
        provider=provider,
        destination=payload.destination,
        duration_days=payload.duration_days,
        budget=payload.budget,
        travel_style=payload.travel_style,
        total_estimated_cost=total_cost,
        summary=summary,
        items=items,
    )
