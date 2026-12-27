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
    "students",
    "budget_travelers",
    "foodies",
    "history_lovers",
    "nature_lovers",
    "adventure_seekers",
    "photographers",
    "hikers",
    "divers",
    "vegetarians",
    "meditation_seekers",
    "wellness_seekers",
    "art_lovers",
    "digital_nomads",
    "night_owls",
]

ALLOWED_TAGS = [
    "adventure", "agriculture", "aquarium", "archaeology", "architecture", "art",
    "bar", "beach", "beer_street", "botanical", "breakfast", "bridge", "budget",
    "cable_car", "cafe", "camping", "cathedral", "cham_tower", "citadel",
    "cloud_hunting", "colonial_architecture", "coral_reef", "countryside", "cozy",
    "craft_village", "culture", "cycling", "dessert", "diving", "egg_coffee",
    "family", "flower_garden", "gallery", "garden_cafe", "heritage", "hidden_gem",
    "hiking", "history", "hot_spring", "hotpot", "iconic", "island", "kayaking",
    "lagoon", "lake", "lighthouse", "live_music", "local_food", "market",
    "mausoleum", "monastery", "mountain", "mud_bath", "museum", "national_park",
    "nature", "night_market", "night_tour", "nightlife", "old_quarter", "onsen",
    "opera_house", "pagoda", "palace", "park", "performance", "photography",
    "pine_forest", "pottery", "quiet", "railway_station", "romantic", "rooftop",
    "royal_cuisine", "scenic", "seafood", "shopping", "snorkeling", "souvenirs",
    "spa", "specialty_coffee", "spiritual", "square", "street_food", "sunrise",
    "sunset", "swimming", "tea", "tea_plantation", "temple", "theme_park",
    "traditional", "traditional_architecture", "traditional_music", "trekking",
    "unesco", "vegetarian", "vegetarian_options", "viewpoint", "vintage",
    "walking_street", "war_heritage", "water_park", "water_sports", "waterfall",
    "wellness", "wildlife", "work_friendly", "workshop", "zen", "zoo",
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
        "vegetarian_only": request.vegetarian_only,
        "advanced_preferences": adv,
    }
    return f"""You are a travel requirement parser for a Vietnam trip planner.
Analyze the user's natural language request together with the form data below and return ONLY valid JSON matching the exact schema.

Supported cities: Huế, Đà Lạt, Hà Nội, Nha Trang, Vũng Tàu.
Allowed categories: {", ".join(ALLOWED_CATEGORIES)}
Allowed tags: {", ".join(ALLOWED_TAGS)}
Allowed price_levels: {", ".join(ALLOWED_PRICE_LEVELS)}
Allowed suitable_for: {", ".join(ALLOWED_SUITABLE_FOR)}
Allowed indoor_outdoor: "indoor", "outdoor", "mixed", or null
Allowed crowd_level: "low", "moderate", "high", or null
Allowed travel_pace: "relaxed", "balanced", "explore", or null

CRITICAL DISTINCTION:
- "hard_constraints": ONLY truly mandatory conditions explicitly required by the user:
  - "must_visit": specific places the user insists on visiting ("phải đi", "bắt buộc", "chắc chắn ghé", "must visit").
  - "must_visit_schedule": any mandatory day/time requirement (e.g., "Đại Nội Huế vào ngày 1").
  - "avoid_categories": ONLY category enum values from Allowed categories that the user explicitly forbids/wants to exclude (e.g., "nightlife", "museum"). NEVER put specific place names or sub-types here.
  - "avoid_tags": ONLY tag enum values from Allowed tags for place sub-types or features the user explicitly forbids (e.g., "Don't go to any mausoleum" -> ["mausoleum"]; "No bars" -> ["bar"]; "No hiking" -> ["hiking", "trekking"]).
  - "avoid_places": ONLY specific proper place names the user explicitly refuses to visit ("không đi Lăng Khải Định" -> ["Lăng Khải Định"]).
  - "vegetarian_only": true if the user strictly eats vegetarian/vegan food ("ăn chay", "chay", "vegetarian", "vegan").
- "preferences": ALL soft preferences used to prioritize and rank locations (NOT hard exclusions):
  - indoor/outdoor, crowd_level, travel_pace, low_walking, family_friendly, low_weather_dependency, prefer_free_or_budget
  - categories, tags, price_levels, suitable_for, interests, preferred_places ("muốn đi", "ưu tiên", "nếu tiện").

Rules:
1. Form values are AUTHORITATIVE and MUST ALWAYS win when they conflict with the prompt (e.g., if form says 4 days and prompt says 3 days, use 4 days). Use the prompt only for extra interests, special requests, and details not specified in the form.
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
    "avoid_categories": [string],
    "avoid_tags": [string],
    "avoid_places": [string],
    "vegetarian_only": boolean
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

    # Form values are authoritative: unconditionally override Gemini output when provided
    if request.city:
        parsed.trip_info.city = request.city
    if request.duration_days is not None:
        parsed.trip_info.duration_days = request.duration_days
    if request.budget is not None:
        parsed.trip_info.budget = request.budget
    if request.currency:
        parsed.trip_info.currency = request.currency
    if request.travelers_group:
        parsed.trip_info.travelers_group = request.travelers_group
    if request.vegetarian_only:
        parsed.hard_constraints.vegetarian_only = True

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
