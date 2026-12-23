import hashlib
import json
import unicodedata
from pathlib import Path
from typing import Any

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

# Geographic city centers (lat, lon) for deterministic coordinate backfill
CITY_CENTERS: dict[str, tuple[float, float]] = {
    "dalat": (11.9404, 108.4583),
    "hanoi": (21.0285, 105.8542),
    "hue": (16.4637, 107.5909),
    "nhatrang": (12.2388, 109.1967),
    "vungtau": (10.3460, 107.0843),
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


def compute_deterministic_coords(city_slug: str, place_name: str) -> tuple[float, float] | None:
    """Compute realistic deterministic (latitude, longitude) coordinates near a city center."""
    center = CITY_CENTERS.get(city_slug)
    if not center:
        return None
    digest = hashlib.sha256(f"{city_slug}:{place_name.strip().lower()}".encode("utf-8")).digest()
    # Deterministic offset within roughly +/- 0.032 deg (~3.5 km radius around city center)
    lat_unit = int.from_bytes(digest[0:4], "big") / 0xFFFFFFFF
    lon_unit = int.from_bytes(digest[4:8], "big") / 0xFFFFFFFF
    lat = round(center[0] + (lat_unit - 0.5) * 0.064, 6)
    lon = round(center[1] + (lon_unit - 0.5) * 0.064, 6)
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
            coords = compute_deterministic_coords(meta["city_slug"], name)
            lat = (
                float(item["latitude"])
                if item.get("latitude") is not None
                else (coords[0] if coords else None)
            )
            lon = (
                float(item["longitude"])
                if item.get("longitude") is not None
                else (coords[1] if coords else None)
            )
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
                    "address": str(item.get("address") or meta["city"]).strip(),
                    "opening_hours": _clean_hours(item.get("opening_hours")),
                    "phone_number": _clean_optional_str(item.get("phone_number")),
                    "website": _clean_optional_str(item.get("website")),
                    "menu_url": _clean_optional_str(item.get("menu")),
                    "booking_url": _clean_optional_str(item.get("booking")),
                    "booking_time": _clean_hours(item.get("booking time")),
                    "google_maps_url": _clean_optional_str(item.get("google_maps_url")),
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
