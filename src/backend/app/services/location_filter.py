import json
import unicodedata
from pathlib import Path
from typing import Any

from app.schemas.ai import (
    AiCityOption,
    EstimatedVisitDuration,
    FilteredLocationItem,
    ParsedTripRequirements,
)

DATA_DIR = Path(__file__).resolve().parent.parent / "data"

CITY_DATA_FILES: list[AiCityOption] = [
    AiCityOption(city="Huế", city_slug="hue", data_file="Hue.json"),
    AiCityOption(city="Đà Lạt", city_slug="dalat", data_file="DaLat.json"),
    AiCityOption(city="Hà Nội", city_slug="hanoi", data_file="HaNoi.json"),
    AiCityOption(city="Nha Trang", city_slug="nhatrang", data_file="NhaTrang.json"),
    AiCityOption(city="Vũng Tàu", city_slug="vungtau", data_file="VungTau.json"),
]

_HIGH_WALKING_KEYWORDS = ("trekking", "hiking", "mountain", "national_park")


class LocationDataNotFoundError(Exception):
    """Raised when the requested city dataset file cannot be found."""


def _normalize(text: str | None) -> str:
    """Lowercase and strip Vietnamese diacritics for flexible string matching."""
    if not text:
        return ""
    decomposed = unicodedata.normalize("NFD", text)
    stripped = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    return stripped.replace("đ", "d").replace("Đ", "D").strip().lower()


def resolve_city_option(city_input: str | None) -> AiCityOption:
    """Resolve a city name or slug to its JSON dataset file metadata."""
    normalized = _normalize(city_input)
    if not normalized:
        raise LocationDataNotFoundError(
            "City is required to load location data. Supported cities: Huế, Đà Lạt, Hà Nội, Nha Trang, Vũng Tàu."
        )

    for option in CITY_DATA_FILES:
        if normalized in (_normalize(option.city), option.city_slug, _normalize(option.data_file.removesuffix(".json"))):
            return option

    raise LocationDataNotFoundError(
        f"Location data file not found for city '{city_input}'. "
        "Supported cities: Huế, Đà Lạt, Hà Nội, Nha Trang, Vũng Tàu."
    )


def load_city_locations(city_option: AiCityOption) -> list[dict[str, Any]]:
    """Read raw location entries from the city's JSON file."""
    file_path = DATA_DIR / city_option.data_file
    if not file_path.is_file():
        raise LocationDataNotFoundError(f"Data file not found: {city_option.data_file}")

    with file_path.open("r", encoding="utf-8") as handle:
        data = json.load(handle)

    if not isinstance(data, list):
        raise ValueError(f"Expected a JSON array in {city_option.data_file}")
    return data


def _matches_requested_name(place: dict[str, Any], queries: list[str]) -> str | None:
    """Return the matching user query if a place matches by id, name, or alias."""
    if not queries:
        return None
    candidates = [str(place.get("id") or ""), str(place.get("name") or "")]
    candidates.extend(str(alias) for alias in (place.get("aliases") or []))
    norm_candidates = [_normalize(c) for c in candidates if c]

    for query in queries:
        norm_q = _normalize(query)
        if not norm_q:
            continue
        for cand in norm_candidates:
            if norm_q == cand or (len(norm_q) >= 3 and (norm_q in cand or cand in norm_q)):
                return query
    return None


def _to_trimmed_item(
    place: dict[str, Any],
    match_type: str,
    reasons: list[str],
    score: int,
) -> FilteredLocationItem:
    """Keep only the fields required for the next itinerary-generation step."""
    raw_duration = place.get("estimated_visit_duration")
    duration = (
        EstimatedVisitDuration(**raw_duration)
        if isinstance(raw_duration, dict)
        else None
    )
    return FilteredLocationItem(
        id=str(place.get("id") or ""),
        name=str(place.get("name") or ""),
        label=place.get("label"),
        category=place.get("category"),
        rating=place.get("rating"),
        opening_hours=place.get("opening_hours"),
        estimated_visit_duration=duration,
        price_level=place.get("price_level"),
        latitude=place.get("latitude"),
        longitude=place.get("longitude"),
        description=place.get("description"),
        match_type=match_type,  # type: ignore[arg-type]
        match_reasons=reasons,
        score=score,
    )


def filter_locations(
    raw_locations: list[dict[str, Any]],
    parsed: ParsedTripRequirements,
) -> tuple[list[FilteredLocationItem], list[str]]:
    """Apply hard constraints and soft-preference scoring in pure Python.

    - `hard_constraints.must_visit`: ALWAYS kept (even if conflicting with avoid/preferences).
    - `hard_constraints.avoid_categories`: hard-excluded (except must_visit).
    - `preferences.*`: NEVER hard-exclude; only add to `score` and `match_reasons` so
      Gemini can still weigh non-matching candidates in the next step.
    Returns `(ordered_locations, unmet_hard_constraints)`.
    """
    hard = parsed.hard_constraints
    prefs = parsed.preferences

    must_visit_queries = hard.must_visit
    avoid_place_queries = [p for p in hard.avoid_places if p]
    preferred_queries = prefs.preferred_places

    avoid_categories = {_normalize(c) for c in hard.avoid_categories if c}
    avoid_tags = {_normalize(t) for t in hard.avoid_tags if t}
    # If Gemini ever puts a specific place name or plural tag word into avoid_categories/avoid_places,
    # handle both safely so exclusions like "Mausoleums" or "Lăng Khải Định" never leak through.
    _known_categories = {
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
    }
    extra_avoid_places = [
        c for c in hard.avoid_categories if c and _normalize(c) not in _known_categories
    ]
    avoid_place_queries.extend(extra_avoid_places)

    # Expand plural/singular forms for tag-based exclusion fallback (e.g., "mausoleums" -> "mausoleum")
    def _tag_variants(raw: str) -> set[str]:
        n = _normalize(raw).replace(" ", "_")
        out = {n}
        if n.endswith("s") and len(n) > 3:
            out.add(n[:-1])
        return out

    expanded_avoid_tags: set[str] = set()
    for t in avoid_tags:
        expanded_avoid_tags.update(_tag_variants(t))
    for p in avoid_place_queries:
        norm_p = _normalize(p).replace(" ", "_")
        if norm_p:
            expanded_avoid_tags.update(_tag_variants(norm_p))
    want_categories = {_normalize(c) for c in prefs.categories if c}
    want_tags = {_normalize(t) for t in prefs.tags if t}
    want_prices = {_normalize(p) for p in prefs.price_levels if p}
    want_suitable = {_normalize(s) for s in prefs.suitable_for if s}
    want_indoor_outdoor = _normalize(prefs.indoor_outdoor)
    want_crowd = _normalize(prefs.crowd_level)

    matched_must_queries: set[str] = set()
    must_visit_items: list[FilteredLocationItem] = []
    preferred_items: list[tuple[int, float, FilteredLocationItem]] = []
    candidate_items: list[tuple[int, float, FilteredLocationItem]] = []

    for place in raw_locations:
        must_match = _matches_requested_name(place, must_visit_queries)
        if must_match:
            matched_must_queries.add(_normalize(must_match))
            must_visit_items.append(
                _to_trimmed_item(
                    place,
                    match_type="must_visit",
                    reasons=[f"Bắt buộc: '{must_match}'"],
                    score=100,
                )
            )
            continue

        if _matches_requested_name(place, avoid_place_queries):
            continue

        category = _normalize(place.get("category"))
        if category and category in avoid_categories:
            continue

        raw_place_tags = {_normalize(t) for t in (place.get("tags") or [])}
        if expanded_avoid_tags and (raw_place_tags & expanded_avoid_tags):
            continue

        # Hard dietary constraint: when vegetarian_only is enabled, exclude non-vegetarian restaurants
        if hard.vegetarian_only and category == "restaurant":
            raw_tags = {_normalize(t) for t in (place.get("tags") or [])}
            if not (raw_tags & {"vegetarian", "vegan", "vegan_friendly", "vegetarian_options"}):
                continue

        # Soft preference scoring (never hard-exclude!)
        score = 0
        reasons: list[str] = []

        pref_match = _matches_requested_name(place, preferred_queries)
        if pref_match:
            score += 20
            reasons.append(f"Ưu tiên địa điểm: '{pref_match}'")

        if want_categories and category in want_categories:
            score += 3
            reasons.append(f"Danh mục: {place.get('category')}")

        place_tags = {_normalize(t) for t in (place.get("tags") or [])}
        matched_tags = sorted(place_tags & want_tags)
        if matched_tags:
            score += len(matched_tags) * 2
            reasons.append(f"Tag: {', '.join(matched_tags)}")

        place_price = _normalize(place.get("price_level"))
        if want_prices and place_price in want_prices:
            score += 2
            reasons.append(f"Mức giá: {place.get('price_level')}")

        if prefs.prefer_free_or_budget and place_price in ("free", "budget"):
            score += 2
            reasons.append("Miễn phí / giá rẻ")

        place_suitable = {_normalize(s) for s in (place.get("suitable_for") or [])}
        matched_suitable = sorted(place_suitable & want_suitable)
        if matched_suitable:
            score += 2
            reasons.append(f"Phù hợp: {', '.join(matched_suitable)}")

        place_io = _normalize(place.get("indoor_outdoor"))
        if want_indoor_outdoor:
            if want_indoor_outdoor == "mixed" and place_io == "mixed":
                score += 2
                reasons.append("Không gian kết hợp trong nhà & ngoài trời")
            elif place_io in (want_indoor_outdoor, "mixed"):
                score += 2
                reasons.append(f"Ưu tiên không gian: {place.get('indoor_outdoor')}")

        place_crowd = _normalize(place.get("crowd_level"))
        if want_crowd and place_crowd == want_crowd:
            score += 2
            reasons.append(f"Độ đông: {place.get('crowd_level')}")

        if prefs.family_friendly and place.get("family_friendly") is True:
            score += 2
            reasons.append("Phù hợp trẻ em / gia đình")

        place_weather = _normalize(place.get("weather_dependency"))
        if prefs.low_weather_dependency and place_weather == "low":
            score += 2
            reasons.append("Ít phụ thuộc thời tiết")

        if prefs.low_walking:
            rec_minutes = (place.get("estimated_visit_duration") or {}).get("recommended_minutes")
            is_high_walk = any(kw in place_tags for kw in _HIGH_WALKING_KEYWORDS)
            if not is_high_walk and (rec_minutes is None or rec_minutes <= 90):
                score += 1
                reasons.append("Hạn chế đi bộ nhiều")

        rating = float(place.get("rating") or 0.0)
        if pref_match:
            preferred_items.append(
                (score, rating, _to_trimmed_item(place, "preferred", reasons, score))
            )
        else:
            candidate_items.append(
                (
                    score,
                    rating,
                    _to_trimmed_item(
                        place,
                        "filtered",
                        reasons or ["Giữ lại để cân nhắc tổng thể"],
                        score,
                    ),
                )
            )

    # Sort softly by (score, rating) descending; keep ALL non-excluded locations
    preferred_items.sort(key=lambda entry: (entry[0], entry[1]), reverse=True)
    candidate_items.sort(key=lambda entry: (entry[0], entry[1]), reverse=True)

    unmet_hard_constraints: list[str] = []
    for query in must_visit_queries:
        if _normalize(query) not in matched_must_queries:
            unmet_hard_constraints.append(
                f"Không tìm thấy địa điểm bắt buộc '{query}' trong dữ liệu thành phố."
            )

    result = (
        must_visit_items
        + [entry[2] for entry in preferred_items]
        + [entry[2] for entry in candidate_items]
    )
    return result, unmet_hard_constraints
