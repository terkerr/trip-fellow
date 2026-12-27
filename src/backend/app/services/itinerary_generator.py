import json
import re
from datetime import date, timedelta
from typing import Any

from app.schemas.ai import (
    FilteredLocationItem,
    GenerateItineraryRequest,
    GenerateItineraryResponse,
    ItineraryActivityPreview,
    ItineraryDayPreview,
    ParsedTripRequirements,
)
from app.services.gemini_client import GeminiError, generate_json
from app.services.location_filter import (
    filter_locations,
    load_city_locations,
    resolve_city_option,
)
from app.services.trip_analyzer import analyze_trip_requirements

_TIME_RE = re.compile(r"^\d{2}:\d{2}$")
_FOOD_CATEGORIES = {"restaurant", "vegetarian_restaurant", "cafe"}
_MEAL_SLOTS = [
    ("breakfast", "07:30", "08:30", 60, (5 * 60, 10 * 60 + 30), "Breakfast", "Flexible local breakfast near your stay."),
    ("lunch", "12:00", "13:00", 60, (11 * 60, 14 * 60 + 30), "Lunch", "Flexible local lunch near your sightseeing area."),
    ("dinner", "18:30", "19:45", 75, (17 * 60, 21 * 60 + 30), "Dinner", "Flexible local dinner to end the day."),
]


def _normalize_time(value: str | None, fallback: str) -> str:
    if isinstance(value, str) and _TIME_RE.match(value.strip()):
        return value.strip()
    return fallback


def _to_minutes(time_str: str) -> int:
    hh, mm = map(int, time_str.split(":"))
    return hh * 60 + mm


def _add_minutes(time_str: str, minutes: int) -> str:
    total = min(_to_minutes(time_str) + max(minutes, 15), 23 * 60 + 45)
    return f"{total // 60:02d}:{total % 60:02d}"


def _diff_minutes(start_str: str, end_str: str) -> int | None:
    diff = _to_minutes(end_str) - _to_minutes(start_str)
    return diff if diff > 0 else None


def _build_itinerary_prompt(
    request: GenerateItineraryRequest,
    parsed: ParsedTripRequirements,
    city_name: str,
    duration_days: int,
    candidates: list[FilteredLocationItem],
) -> str:
    """Build a concise prompt using only trimmed candidate locations."""
    compact_candidates = [
        {
            "id": c.id,
            "name": c.name,
            "category": c.category,
            "rating": c.rating,
            "opening_hours": c.opening_hours,
            "recommended_minutes": (
                c.estimated_visit_duration.recommended_minutes
                if c.estimated_visit_duration
                else 60
            ),
            "price_level": c.price_level,
            "lat": round(c.latitude, 4) if c.latitude is not None else None,
            "lng": round(c.longitude, 4) if c.longitude is not None else None,
            "match_type": c.match_type,
            "description": (c.description or "")[:140],
        }
        for c in candidates
    ]

    variation_note = ""
    if request.variation_seed is not None:
        variation_note = (
            f"\nVariation request #{request.variation_seed}: Create a fresh, meaningfully different "
            "itinerary (change order, pacing, or swap optional places with other candidates) "
            "while STILL including every must_visit place."
        )

    pace = parsed.preferences.travel_pace or parsed.trip_info.travel_pace or "balanced"
    pace_guide = {
        "relaxed": "2 sightseeing stops plus 3 meals per day with generous breaks.",
        "balanced": "3 sightseeing stops plus 3 meals per day balancing exploration and rest.",
        "explore": "4-5 sightseeing stops plus 3 meals per day covering many highlights.",
    }.get(pace, "3 sightseeing stops plus 3 meals per day.")

    vegetarian_rule = ""
    if parsed.hard_constraints.vegetarian_only:
        vegetarian_rule = (
            "\n- STRICT VEGETARIAN MODE: For ALL dining stops (Breakfast/Lunch/Dinner), "
            "you MUST ONLY select vegetarian restaurants (category='vegetarian_restaurant' or vegetarian-tagged). "
            "NEVER select non-vegetarian restaurants. If no vegetarian restaurant is available, use "
            "location_id: null and generic_title: 'Vegetarian Breakfast' | 'Vegetarian Lunch' | 'Vegetarian Dinner'."
        )

    return f"""You are a smart Vietnam travel itinerary planner.
Create a realistic {duration_days}-day itinerary for {city_name}.
Write the trip title, summary, day titles, day summaries, and reasons in clear English. Keep original Vietnamese place names untouched.

CRITICAL RULES:
1. Authoritative trip duration is EXACTLY {duration_days} days. Do NOT override form values using the prompt.
2. You MUST ONLY use location IDs from the Candidate Locations list below. NEVER invent new named places or fake IDs.
3. Every place with match_type="must_visit" MUST appear in the itinerary.
4. Respect hard_constraints.must_visit_schedule if specified.
5. EVERY SINGLE DAY must include all 3 meals:
   - Breakfast (around 07:00-09:00)
   - Lunch (around 11:30-13:30)
   - Dinner (around 18:00-20:00)
6. Prefer DIFFERENT restaurants and sightseeing places for each slot across the trip. ONLY if there are not enough unique suitable places left for a long trip, you may REUSE a suitable place from the Candidate Locations list on a later day (avoid repeating the same place on the same day).{vegetarian_rule}
7. If no suitable real restaurant exists in the list, set "location_id": null and "generic_title": "Breakfast" | "Lunch" | "Dinner" instead of inventing a fake venue name.
8. Respect opening_hours logically and use soft preferences to prioritize choices (without dropping great overall options).
9. Pacing guideline ({pace}): {pace_guide}
10. GEOGRAPHIC OPTIMIZATION: Use `lat` and `lng` coordinates to group nearby places on the same day and order consecutive stops to minimize backtracking and travel time. Choose meals (especially lunch and dinner) close to that day's sightseeing cluster when possible. (If coordinates are null, rely on the venue description/context.)
11. Return ONLY valid JSON with no markdown code fences.{variation_note}

Parsed requirements:
{json.dumps(parsed.model_dump(), ensure_ascii=False)}

Candidate locations:
{json.dumps(compact_candidates, ensure_ascii=False)}

Required JSON schema:
{{
  "title": "Short, appealing trip title in English",
  "summary": "1-2 sentence overview in English",
  "days": [
    {{
      "day_number": 1,
      "title": "Day 1 theme in English",
      "summary": "Short day summary in English",
      "activities": [
        {{
          "location_id": "exact-id-from-candidates-or-null",
          "generic_title": "Optional generic meal label only when location_id is null",
          "start_time": "08:00",
          "end_time": "09:00",
          "reason": "Short reason for choosing this stop in English"
        }}
      ]
    }}
  ]
}}
"""


def _is_vegetarian_place(place: dict[str, Any]) -> bool:
    cat = str(place.get("category") or "").lower()
    if cat == "vegetarian_restaurant":
        return True
    tags = {str(t).lower() for t in (place.get("tags") or [])}
    return bool(tags & {"vegetarian", "vegan", "vegan_friendly", "vegetarian_options"})


def _ensure_three_meals_per_day(
    days: list[ItineraryDayPreview],
    food_pool: list[dict[str, Any]],
    seen_ids: set[str],
    *,
    vegetarian_only: bool = False,
) -> list[str]:
    """Guarantee every day has Breakfast, Lunch, and Dinner.

    Prefers unused venues from `food_pool`. When all unique venues have been
    used on a long trip, allows reusing suitable venues (least-used first,
    avoiding same-day duplicates). In vegetarian_only mode, only vegetarian
    venues are allowed.
    """
    warnings: list[str] = []
    allowed_pool = (
        [p for p in food_pool if _is_vegetarian_place(p)]
        if vegetarian_only
        else list(food_pool)
    )
    if vegetarian_only and not allowed_pool:
        warnings.append(
            "No dedicated vegetarian restaurants were found in this city's dataset; generic vegetarian meal breaks were used."
        )

    usage_count: dict[str, int] = {
        str(p.get("id")): (1 if str(p.get("id")) in seen_ids else 0)
        for p in allowed_pool
        if p.get("id")
    }

    for day in days:
        added_any = False
        day_ids = {act.location_id for act in day.activities if not act.is_generic}

        for meal_key, default_start, default_end, duration, (win_start, win_end), label, desc in _MEAL_SLOTS:
            has_meal = any(
                (
                    (act.is_generic and meal_key in act.name.lower())
                    or (
                        (act.category or "").lower() in _FOOD_CATEGORIES
                        and win_start <= _to_minutes(act.start_time) <= win_end
                    )
                )
                for act in day.activities
            )
            if has_meal:
                continue

            added_any = True
            display_label = f"Vegetarian {label}" if vegetarian_only else label
            display_desc = (
                f"Flexible vegetarian {label.lower()} option near your route."
                if vegetarian_only
                else desc
            )

            # First pick unused venues; if exhausted (long trip), reuse least-used venues
            eligible = [
                p for p in allowed_pool
                if str(p.get("id")) not in day_ids
                and (
                    (meal_key == "breakfast" and str(p.get("category") or "").lower() in ("cafe", "restaurant", "vegetarian_restaurant"))
                    or (meal_key in ("lunch", "dinner") and str(p.get("category") or "").lower() in ("restaurant", "vegetarian_restaurant"))
                )
            ]
            if not eligible:
                eligible = [p for p in allowed_pool if str(p.get("id")) not in day_ids]

            chosen = None
            if eligible:
                eligible.sort(key=lambda p: usage_count.get(str(p.get("id")), 0))
                chosen = eligible[0]

            if chosen is not None:
                cid = str(chosen.get("id"))
                reused = usage_count.get(cid, 0) > 0
                usage_count[cid] = usage_count.get(cid, 0) + 1
                seen_ids.add(cid)
                day_ids.add(cid)
                io_val = str(chosen.get("indoor_outdoor") or "").lower()
                avg_spend = chosen.get("average_spending")
                est_cost = float(avg_spend) if isinstance(avg_spend, (int, float)) else 0.0
                reason = (
                    f"Revisited for {display_label.lower()} (limited unique venues for this trip length)."
                    if reused
                    else f"Added for {display_label.lower()} to complete your daily meal schedule."
                )
                day.activities.append(
                    ItineraryActivityPreview(
                        location_id=cid,
                        name=str(chosen.get("name") or cid),
                        label=chosen.get("label"),
                        category=chosen.get("category"),
                        start_time=default_start,
                        end_time=default_end,
                        duration_minutes=duration,
                        description=chosen.get("description"),
                        reason=reason,
                        match_type="suggested",
                        estimated_cost=est_cost,
                        latitude=chosen.get("latitude"),
                        longitude=chosen.get("longitude"),
                        is_outdoor=io_val in ("outdoor", "mixed"),
                        is_generic=False,
                    )
                )
            else:
                day.activities.append(
                    ItineraryActivityPreview(
                        location_id=f"__generic_{meal_key}_day_{day.day_number}",
                        name=display_label,
                        label="Meal",
                        category="dining",
                        start_time=default_start,
                        end_time=default_end,
                        duration_minutes=duration,
                        description=display_desc,
                        reason=f"Suggested {display_label.lower()} break.",
                        match_type="suggested",
                        estimated_cost=0.0,
                        latitude=None,
                        longitude=None,
                        is_outdoor=False,
                        is_generic=True,
                    )
                )

        if added_any:
            day.activities.sort(key=lambda a: _to_minutes(a.start_time))

    return warnings


def generate_itinerary_preview(
    request: GenerateItineraryRequest,
) -> GenerateItineraryResponse:
    """Analyze prompt (form values take priority), score candidates in Python, generate preview, and validate."""
    parsed = analyze_trip_requirements(request)

    # Form city & duration strictly take priority over anything inferred from the prompt
    target_city = request.city or parsed.trip_info.city
    city_option = resolve_city_option(target_city)
    raw_locations = load_city_locations(city_option)

    valid_by_id: dict[str, dict[str, Any]] = {
        str(loc.get("id")): loc for loc in raw_locations if loc.get("id")
    }

    scored_locations, unmet = filter_locations(raw_locations, parsed)

    # Include must_visit, preferred, enough distinct dining options, and top sightseeing candidates
    must_and_pref = [
        loc for loc in scored_locations if loc.match_type in ("must_visit", "preferred")
    ]
    used_candidate_ids = {loc.id for loc in must_and_pref}
    dining_candidates = [
        loc
        for loc in scored_locations
        if loc.id not in used_candidate_ids and (loc.category or "").lower() in _FOOD_CATEGORIES
    ]
    other_candidates = [
        loc
        for loc in scored_locations
        if loc.id not in used_candidate_ids and (loc.category or "").lower() not in _FOOD_CATEGORIES
    ]
    candidates = must_and_pref + dining_candidates[:14] + other_candidates[:16]

    # Authoritative duration from form when provided
    duration_days = request.duration_days if request.duration_days is not None else (parsed.trip_info.duration_days or 3)
    duration_days = max(1, min(duration_days, 14))

    prompt_text = _build_itinerary_prompt(
        request=request,
        parsed=parsed,
        city_name=city_option.city,
        duration_days=duration_days,
        candidates=candidates,
    )
    raw_response = generate_json(prompt_text)
    cleaned = raw_response.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`").removeprefix("json").strip()

    try:
        data = json.loads(cleaned)
    except json.JSONDecodeError as exc:
        raise GeminiError(
            "Gemini returned invalid itinerary JSON. Please try generating again.",
            status_code=502,
        ) from exc

    raw_days = data.get("days")
    if not isinstance(raw_days, list) or not raw_days:
        raise GeminiError(
            "Gemini did not return any itinerary days. Please try again.",
            status_code=502,
        )

    match_type_by_id = {c.id: c.match_type for c in candidates}
    start_date: date | None = request.start_date
    validated_days: list[ItineraryDayPreview] = []
    seen_ids: set[str] = set()

    for idx in range(duration_days):
        day_obj = raw_days[idx] if idx < len(raw_days) and isinstance(raw_days[idx], dict) else {}
        day_number = idx + 1
        raw_acts = day_obj.get("activities") or []
        activities: list[ItineraryActivityPreview] = []
        cursor_time = "08:00"

        day_seen_ids: set[str] = set()

        for act_idx, act in enumerate(raw_acts):
            if not isinstance(act, dict):
                continue
            raw_loc_id = act.get("location_id")
            if raw_loc_id is None or str(raw_loc_id).strip().lower() in ("", "null", "none"):
                generic_title = str(act.get("generic_title") or "").strip()
                if not generic_title:
                    continue
                start_time = _normalize_time(act.get("start_time"), cursor_time)
                end_time = _normalize_time(act.get("end_time"), _add_minutes(start_time, 60))
                actual_minutes = _diff_minutes(start_time, end_time) or 60
                cursor_time = _add_minutes(end_time, 30)
                activities.append(
                    ItineraryActivityPreview(
                        location_id=f"__generic_d{day_number}_{act_idx}",
                        name=generic_title,
                        label="Meal",
                        category="dining",
                        start_time=start_time,
                        end_time=end_time,
                        duration_minutes=actual_minutes,
                        description="Flexible dining stop near your route.",
                        reason=str(act.get("reason") or "").strip() or None,
                        match_type="suggested",
                        estimated_cost=0.0,
                        latitude=None,
                        longitude=None,
                        is_outdoor=False,
                        is_generic=True,
                    )
                )
                continue

            loc_id = str(raw_loc_id).strip()
            place = valid_by_id.get(loc_id)
            if not place or loc_id in day_seen_ids:
                # Reject invented IDs or same-day duplicates (cross-day reuse is allowed for long trips)
                continue

            # Hard dietary guard: never allow non-vegetarian restaurants in vegetarian_only mode
            if (
                parsed.hard_constraints.vegetarian_only
                and str(place.get("category") or "").lower() == "restaurant"
                and not _is_vegetarian_place(place)
                and match_type_by_id.get(loc_id) != "must_visit"
            ):
                continue

            day_seen_ids.add(loc_id)
            seen_ids.add(loc_id)
            rec_minutes = (
                (place.get("estimated_visit_duration") or {}).get("recommended_minutes")
                or 60
            )
            start_time = _normalize_time(act.get("start_time"), cursor_time)
            end_time = _normalize_time(
                act.get("end_time"), _add_minutes(start_time, int(rec_minutes))
            )
            actual_minutes = _diff_minutes(start_time, end_time)
            if actual_minutes is None:
                end_time = _add_minutes(start_time, int(rec_minutes))
                actual_minutes = _diff_minutes(start_time, end_time) or int(rec_minutes)
            cursor_time = _add_minutes(end_time, 30)

            raw_match = match_type_by_id.get(loc_id, "filtered")
            match_type = raw_match if raw_match in ("must_visit", "preferred") else "suggested"

            io_val = str(place.get("indoor_outdoor") or "").lower()
            is_outdoor = io_val in ("outdoor", "mixed")

            avg_spend = place.get("average_spending")
            est_cost = float(avg_spend) if isinstance(avg_spend, (int, float)) else 0.0

            activities.append(
                ItineraryActivityPreview(
                    location_id=loc_id,
                    name=str(place.get("name") or loc_id),
                    label=place.get("label"),
                    category=place.get("category"),
                    start_time=start_time,
                    end_time=end_time,
                    duration_minutes=actual_minutes,
                    description=place.get("description"),
                    reason=str(act.get("reason") or "").strip() or None,
                    match_type=match_type,  # type: ignore[arg-type]
                    estimated_cost=est_cost,
                    latitude=place.get("latitude"),
                    longitude=place.get("longitude"),
                    is_outdoor=is_outdoor,
                    is_generic=False,
                )
            )

        activities.sort(key=lambda a: _to_minutes(a.start_time))
        day_date = (start_date + timedelta(days=idx)) if start_date else None
        validated_days.append(
            ItineraryDayPreview(
                day_number=day_number,
                day_index=idx,
                date=day_date,
                title=str(day_obj.get("title") or f"Day {day_number}"),
                summary=str(day_obj.get("summary") or "").strip() or None,
                activities=activities,
            )
        )

    # Guarantee Breakfast, Lunch, and Dinner on every day (allowing reuse when unique venues run out)
    food_pool = [
        loc for loc in raw_locations if str(loc.get("category") or "").lower() in _FOOD_CATEGORIES
    ]
    meal_warnings = _ensure_three_meals_per_day(
        validated_days,
        food_pool,
        seen_ids,
        vegetarian_only=parsed.hard_constraints.vegetarian_only,
    )
    unmet.extend(meal_warnings)

    for loc in must_and_pref:
        if loc.match_type == "must_visit" and loc.id not in seen_ids:
            unmet.append(
                f"Must-visit place '{loc.name}' could not be placed in the itinerary."
            )

    return GenerateItineraryResponse(
        title=str(data.get("title") or f"{duration_days}-Day {city_option.city} Itinerary"),
        summary=str(data.get("summary") or "").strip() or None,
        city=city_option.city,
        data_file=city_option.data_file,
        duration_days=duration_days,
        budget=request.budget if request.budget is not None else parsed.trip_info.budget,
        currency=request.currency or parsed.trip_info.currency or "VND",
        travelers_group=request.travelers_group or parsed.trip_info.travelers_group,
        travel_pace=parsed.preferences.travel_pace or parsed.trip_info.travel_pace,
        start_date=start_date,
        days=validated_days,
        unmet_hard_constraints=unmet,
        notes=parsed.notes,
    )
