import json

from pydantic import ValidationError

from app.schemas.ai import AnalyzeTripRequest, ParsedTripRequirements
from app.services.gemini_client import GeminiError, generate_json

ALLOWED_CATEGORIES = [
    "attraction",
    "nature",
    "temple",
    "museum",
    "park",
    "craft_village",
    "market",
    "beach",
    "wellness",
    "entertainment",
    "nightlife",
    "restaurant",
    "vegetarian_restaurant",
    "cafe",
]

ALLOWED_PRICE_LEVELS = ["free", "budget", "moderate", "upscale"]

ALLOWED_SUITABLE_FOR = [
    "solo",
    "couples",
    "families",
    "friends",
    "groups",
    "seniors",
    "youth",
    "children",
    "budget_travelers",
    "foodies",
    "history_lovers",
    "nature_lovers",
    "photographers",
    "hikers",
    "vegetarians",
    "wellness_seekers",
    "art_lovers",
    "digital_nomads",
    "night_owls",
]


def _build_prompt(request: AnalyzeTripRequest) -> str:
    """Build a concise instruction prompt combining user text, form fields, and advanced preferences."""
    adv = request.advanced_preferences.model_dump() if request.advanced_preferences else {}
    form_context = {
        "city": request.city,
        "duration_days": request.duration_days,
        "budget": request.budget,
        "currency": request.currency,
        "travelers_group": request.travelers_group,
        "interests": request.interests,
        "advanced_preferences": adv,
    }
    return f"""You are a travel requirement parser for a Vietnam trip planner.
Analyze the user's natural language request together with the form data below and return ONLY valid JSON matching the exact schema.

Supported cities: Huế, Đà Lạt, Hà Nội, Nha Trang, Vũng Tàu.
Allowed categories: {", ".join(ALLOWED_CATEGORIES)}
Allowed price_levels: {", ".join(ALLOWED_PRICE_LEVELS)}
Allowed suitable_for: {", ".join(ALLOWED_SUITABLE_FOR)}
Allowed indoor_outdoor: "indoor", "outdoor", "mixed", or null
Allowed crowd_level: "low", "moderate", "high", or null
Allowed travel_pace: "relaxed", "balanced", "explore", or null

CRITICAL DISTINCTION:
- "hard_constraints": ONLY truly mandatory conditions explicitly required by the user:
  - "must_visit": specific places the user insists on visiting ("phải đi", "bắt buộc", "chắc chắn ghé", "must visit").
  - "must_visit_schedule": any mandatory day/time requirement (e.g., "Đại Nội Huế vào ngày 1").
  - "avoid_categories": categories the user explicitly forbids/wants to exclude.
- "preferences": ALL soft preferences used to prioritize and rank locations (NOT hard exclusions):
  - indoor/outdoor, crowd_level, travel_pace, low_walking, family_friendly, low_weather_dependency, prefer_free_or_budget
  - categories, tags, price_levels, suitable_for, interests, preferred_places ("muốn đi", "ưu tiên", "nếu tiện").

Rules:
1. Form values take priority when specified; otherwise infer from the prompt.
2. Do NOT invent places that the user did not mention.
3. Return ONLY raw JSON with no markdown code fences.

Required JSON schema:
{{
  "trip_info": {{
    "city": string | null,
    "duration_days": integer | null,
    "budget": number | null,
    "currency": string,
    "travelers_group": string | null,
    "travel_pace": "relaxed" | "balanced" | "explore" | null
  }},
  "hard_constraints": {{
    "must_visit": [string],
    "must_visit_schedule": [string],
    "avoid_categories": [string]
  }},
  "preferences": {{
    "interests": [string],
    "categories": [string],
    "tags": [string],
    "price_levels": [string],
    "suitable_for": [string],
    "preferred_places": [string],
    "indoor_outdoor": string | null,
    "crowd_level": string | null,
    "travel_pace": "relaxed" | "balanced" | "explore" | null,
    "low_walking": boolean,
    "family_friendly": boolean,
    "low_weather_dependency": boolean,
    "prefer_free_or_budget": boolean
  }},
  "notes": string | null
}}

Form data:
{json.dumps(form_context, ensure_ascii=False)}

User prompt:
\"\"\"{request.prompt}\"\"\"
"""


def analyze_trip_requirements(request: AnalyzeTripRequest) -> ParsedTripRequirements:
    """Call Gemini to convert user prompt + form data into structured requirements."""
    raw_text = generate_json(_build_prompt(request))
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`").removeprefix("json").strip()

    try:
        data = json.loads(cleaned)
    except json.JSONDecodeError as exc:
        raise GeminiError(
            "Gemini API returned invalid JSON. Please try rephrasing your prompt.",
            status_code=502,
        ) from exc

    try:
        parsed = ParsedTripRequirements.model_validate(data)
    except ValidationError as exc:
        raise GeminiError(
            f"Gemini response did not match the expected schema: {exc.errors()[0]['msg']}",
            status_code=502,
        ) from exc

    # Preserve explicit form trip_info fields
    if request.city and not parsed.trip_info.city:
        parsed.trip_info.city = request.city
    if request.duration_days is not None and parsed.trip_info.duration_days is None:
        parsed.trip_info.duration_days = request.duration_days
    if request.budget is not None and parsed.trip_info.budget is None:
        parsed.trip_info.budget = request.budget
    if request.currency:
        parsed.trip_info.currency = request.currency
    if request.travelers_group and not parsed.trip_info.travelers_group:
        parsed.trip_info.travelers_group = request.travelers_group

    # Merge explicit advanced_preferences form fields (soft preferences only)
    adv = request.advanced_preferences
    if adv is not None:
        if adv.indoor_outdoor is not None:
            parsed.preferences.indoor_outdoor = adv.indoor_outdoor
        if adv.crowd_level is not None:
            parsed.preferences.crowd_level = adv.crowd_level
        if adv.travel_pace is not None:
            parsed.preferences.travel_pace = adv.travel_pace
            parsed.trip_info.travel_pace = adv.travel_pace
        if adv.low_walking:
            parsed.preferences.low_walking = True
        if adv.family_friendly:
            parsed.preferences.family_friendly = True
        if adv.low_weather_dependency:
            parsed.preferences.low_weather_dependency = True
        if adv.prefer_free_or_budget:
            parsed.preferences.prefer_free_or_budget = True

    return parsed
