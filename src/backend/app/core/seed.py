import hashlib
import json
import math
import re
import unicodedata
from functools import cache
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.models.location import Location

DATA_DIR = Path(__file__).resolve().parent.parent / "data"

CITY_CATALOG: list[dict[str, str]] = [
    {
        "filename": "DaLat.json",
        "city": "Đà Lạt",
        "city_slug": "dalat",
        "cover_image": "/images/dalat.svg",
    },
    {
        "filename": "HaNoi.json",
        "city": "Hà Nội",
        "city_slug": "hanoi",
        "cover_image": "/images/hanoi.svg",
    },
    {
        "filename": "Hue.json",
        "city": "Huế",
        "city_slug": "hue",
        "cover_image": "/images/hue.svg",
    },
    {
        "filename": "NhaTrang.json",
        "city": "Nha Trang",
        "city_slug": "nhatrang",
        "cover_image": "/images/nhatrang.svg",
    },
    {
        "filename": "VungTau.json",
        "city": "Vũng Tàu",
        "city_slug": "vungtau",
        "cover_image": "/images/vungtau.svg",
    },
]

# Inland-safe city centers and (lat_radius, lon_radius) spreads for Vietnamese destinations
CITY_COORDS: dict[str, tuple[float, float, float, float]] = {
    "dalat": (11.9404, 108.4383, 0.018, 0.022),
    "hanoi": (21.0285, 105.8480, 0.020, 0.020),
    "hue": (16.4637, 107.5850, 0.016, 0.020),
    "nhatrang": (12.2450, 109.1880, 0.015, 0.006),
    "vungtau": (10.3520, 107.0840, 0.010, 0.008),
}

_CITY_ALIASES: dict[str, dict[str, str]] = {
    "dalat": CITY_CATALOG[0],
    "da lat": CITY_CATALOG[0],
    "hanoi": CITY_CATALOG[1],
    "ha noi": CITY_CATALOG[1],
    "hue": CITY_CATALOG[2],
    "nhatrang": CITY_CATALOG[3],
    "nha trang": CITY_CATALOG[3],
    "vungtau": CITY_CATALOG[4],
    "vung tau": CITY_CATALOG[4],
}

_GMAPS_AT_PATTERN = re.compile(r"@(-?\d+\.\d+),(-?\d+\.\d+)")
_GMAPS_3D4D_PATTERN = re.compile(r"!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)")


def strip_accents(value: str) -> str:
    """Fold Vietnamese diacritics into ASCII lowercase-friendly text for search."""
    normalized = unicodedata.normalize("NFD", value.replace("đ", "d").replace("Đ", "D"))
    return "".join(ch for ch in normalized if unicodedata.category(ch) != "Mn")


def resolve_city_meta(destination: str | None) -> dict[str, str] | None:
    """Resolve a free-form destination string to a known catalog city entry if matched."""
    if not destination:
        return None
    cleaned = strip_accents(destination).lower().strip()
    compact = cleaned.replace(" ", "").replace("-", "")
    if compact in _CITY_ALIASES:
        return _CITY_ALIASES[compact]
    for alias, meta in _CITY_ALIASES.items():
        if alias in cleaned or alias.replace(" ", "") in compact:
            return meta
    return None


def _valid_pair(latitude: Any, longitude: Any) -> tuple[float, float] | None:
    """Only accept a complete finite pair. Never mix a known axis with an estimate."""
    if isinstance(latitude, bool) or isinstance(longitude, bool):
        return None
    try:
        lat, lon = float(latitude), float(longitude)
    except (ValueError, TypeError, OverflowError):
        return None
    if -90 <= lat <= 90 and -180 <= lon <= 180:
        return lat, lon
    return None


def _explicit_coords(item: dict[str, Any]) -> tuple[float, float] | None:
    return _valid_pair(item.get("latitude"), item.get("longitude")) or _valid_pair(
        item.get("lat"), item.get("lng", item.get("long", item.get("lon")))
    )


def extract_coords_from_url(url: str | None) -> tuple[float, float] | None:
    """Extract (latitude, longitude) from a Google Maps URL when embedded."""
    if not url:
        return None
    match = _GMAPS_3D4D_PATTERN.search(url)
    if match and (point := _valid_pair(*match.groups())):
        return point
    try:
        params = parse_qs(urlparse(url).query)
    except ValueError:
        return None
    for key in ("query", "q"):
        for value in params.get(key, []):
            parts = value.split(",")
            if len(parts) == 2 and (point := _valid_pair(*parts)):
                return point
    # A viewport center alone need not be the point of interest.
    match = _GMAPS_AT_PATTERN.search(url)
    return _valid_pair(*match.groups()) if match else None


@cache
def catalog_estimates() -> frozenset[tuple[str, str]]:
    """Find unresolved catalog keys once per API process without recomputing pins."""
    keys = set()
    for meta in CITY_CATALOG:
        path = DATA_DIR / meta["filename"]
        if not path.exists():
            continue
        for item in json.loads(path.read_text(encoding="utf-8")):
            if not (_explicit_coords(item) or extract_coords_from_url(item.get("google_maps_url"))):
                keys.add((meta["city_slug"], item["name"].strip()))
    return frozenset(keys)


def compute_deterministic_coords(
    city_slug: str,
    place_name: str,
    address: str = "",
    *,
    anchor: tuple[float, float] | None = None,
) -> tuple[float, float] | None:
    """Estimate near an address anchor, using a city fallback only for unanchored data."""
    bounds = CITY_COORDS.get(city_slug)
    if not bounds:
        return None
    center_lat, center_lon, lat_spread, lon_spread = bounds
    seed_key = f"{city_slug}:{place_name.strip().lower()}:{address.strip().lower()}"
    digest = hashlib.sha256(seed_key.encode("utf-8")).digest()
    unit_lat = (int.from_bytes(digest[:4], "big") / 0xFFFFFFFF) * 2.0 - 1.0
    unit_lon = (int.from_bytes(digest[4:8], "big") / 0xFFFFFFFF) * 2.0 - 1.0
    if anchor is not None:
        # The offset only separates nearby pins. The address match determines accuracy.
        center_lat, center_lon = anchor
        lat_spread = 12.0 / 111_320
        lon_spread = lat_spread / max(0.01, math.cos(math.radians(center_lat)))
    lat = round(center_lat + unit_lat * lat_spread, 6)
    lon = round(center_lon + unit_lon * lon_spread, 6)
    return lat, lon


def _clean_optional_str(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _clean_hours(value: Any) -> list[str] | None:
    if not value or not isinstance(value, list):
        return None
    cleaned = [str(item).strip() for item in value if str(item).strip()]
    return cleaned or None


def load_catalog_records(data_dir: Path = DATA_DIR) -> list[dict[str, Any]]:
    """Load and normalize all destination location records from JSON files."""
    records: list[dict[str, Any]] = []
    for meta in CITY_CATALOG:
        file_path = data_dir / meta["filename"]
        if not file_path.exists():
            continue
        items = json.loads(file_path.read_text(encoding="utf-8"))
        for item in items:
            name = str(item["name"]).strip()
            address = str(item.get("address") or meta["city"]).strip()
            gmaps_url = _clean_optional_str(item.get("google_maps_url"))

            coords = _explicit_coords(item) or extract_coords_from_url(gmaps_url)
            if coords is None:
                hint = item.get("coordinate_hint") or {}
                anchor = _valid_pair(hint.get("latitude"), hint.get("longitude"))
                coords = compute_deterministic_coords(meta["city_slug"], name, address, anchor=anchor)
            lat, lon = coords or (None, None)

            records.append(
                {
                    "city": meta["city"],
                    "city_slug": meta["city_slug"],
                    "label": str(item.get("label") or "địa điểm tham quan").strip(),
                    "name": name,
                    "rating": float(item["rating"]) if item.get("rating") is not None else None,
                    "review_count": (
                        int(item["review_count"])
                        if item.get("review_count") is not None
                        else None
                    ),
                    "address": address,
                    "opening_hours": _clean_hours(item.get("opening_hours")),
                    "phone_number": _clean_optional_str(item.get("phone_number")),
                    "website": _clean_optional_str(item.get("website")),
                    "menu_url": _clean_optional_str(item.get("menu")),
                    "booking_url": _clean_optional_str(item.get("booking")),
                    "booking_time": _clean_hours(item.get("booking time")),
                    "google_maps_url": gmaps_url,
                    "description": _clean_optional_str(item.get("description")),
                    "latitude": lat,
                    "longitude": lon,
                    "is_catalog": True,
                    "source_file": meta["filename"],
                }
            )
    return records


def seed_locations(
    db: Session,
    data_dir: Path = DATA_DIR,
    *,
    commit: bool = True,
) -> dict[str, int]:
    """Idempotently insert or update curated JSON locations into the database."""
    records = load_catalog_records(data_dir=data_dir)
    existing_rows = db.scalars(
        select(Location).where(Location.is_catalog.is_(True))
    ).all()
    existing_by_key = {
        (row.city_slug, row.name, row.source_file): row for row in existing_rows
    }

    inserted = 0
    updated = 0
    for rec in records:
        key = (rec["city_slug"], rec["name"], rec["source_file"])
        existing = existing_by_key.get(key)
        if existing is None:
            db.add(Location(**rec))
            inserted += 1
        else:
            changed = False
            for field, value in rec.items():
                if getattr(existing, field) != value:
                    setattr(existing, field, value)
                    changed = True
            if changed:
                updated += 1

    if inserted or updated:
        if commit:
            db.commit()
        else:
            db.flush()
    return {"inserted": inserted, "updated": updated, "total": len(records)}


def main() -> None:
    """CLI entrypoint to seed destination catalog locations into PostgreSQL."""
    with SessionLocal() as db:
        result = seed_locations(db)
        print(
            f"Location catalog seed complete: "
            f"{result['inserted']} inserted, {result['updated']} updated, "
            f"{result['total']} total catalog entries."
        )


if __name__ == "__main__":
    main()
