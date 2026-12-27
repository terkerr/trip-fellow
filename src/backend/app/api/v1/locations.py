import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.seed import (
    CITY_CATALOG,
    compute_deterministic_coords,
    extract_coords_from_url,
    resolve_city_meta,
    strip_accents,
)
from app.models.location import Location
from app.models.user import User
from app.schemas.location import (
    DestinationSummaryResponse,
    LocationCreateRequest,
    LocationResponse,
)

router = APIRouter(prefix="/locations", tags=["Locations"])


@router.get("/destinations", response_model=list[DestinationSummaryResponse])
def list_destinations(
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
) -> list[DestinationSummaryResponse]:
    """Return available seeded destinations with place counts and category labels."""
    catalog_rows = db.scalars(
        select(Location).where(Location.is_catalog.is_(True))
    ).all()

    by_slug: dict[str, list[Location]] = {}
    for row in catalog_rows:
        by_slug.setdefault(row.city_slug, []).append(row)

    summaries: list[DestinationSummaryResponse] = []
    for meta in CITY_CATALOG:
        rows = by_slug.get(meta["city_slug"], [])
        labels = sorted({row.label for row in rows})
        summaries.append(
            DestinationSummaryResponse(
                city=meta["city"],
                city_slug=meta["city_slug"],
                cover_image=meta["cover_image"],
                total_places=len(rows),
                labels=labels,
            )
        )
    return summaries


@router.get("", response_model=list[LocationResponse])
def list_locations(
    city: str | None = Query(default=None, description="City name or slug filter"),
    label: str | None = Query(default=None, description="Place label filter"),
    q: str | None = Query(default=None, description="Search by name, address, or description"),
    catalog_only: bool = Query(default=True),
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
) -> list[Location]:
    """Search and filter destination catalog places stored in the database."""
    stmt = select(Location)
    if catalog_only:
        stmt = stmt.where(Location.is_catalog.is_(True))

    if city and city.strip():
        city_meta = resolve_city_meta(city)
        if city_meta:
            stmt = stmt.where(Location.city_slug == city_meta["city_slug"])
        else:
            stmt = stmt.where(Location.city_slug == city.strip().lower())

    if label and label.strip() and label.strip().lower() != "all":
        stmt = stmt.where(Location.label == label.strip())

    stmt = stmt.order_by(Location.rating.desc().nullslast(), Location.review_count.desc().nullslast(), Location.name.asc())
    rows = list(db.scalars(stmt).all())

    if q and q.strip():
        needle = strip_accents(q).lower().strip()
        rows = [
            row
            for row in rows
            if needle in strip_accents(row.name).lower()
            or needle in strip_accents(row.address).lower()
            or (row.description and needle in strip_accents(row.description).lower())
            or needle in strip_accents(row.label).lower()
        ]

    return rows[offset : offset + limit]


@router.get("/{location_id}", response_model=LocationResponse)
def get_location(
    location_id: uuid.UUID,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
) -> Location:
    """Fetch full details for a single location record."""
    location = db.get(Location, location_id)
    if not location:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Location not found.",
        )
    return location


@router.post("", response_model=LocationResponse, status_code=status.HTTP_201_CREATED)
def create_custom_location(
    payload: LocationCreateRequest,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
) -> Location:
    """Save a user-defined custom location for itinerary activities."""
    city_meta = resolve_city_meta(payload.city)
    city = city_meta["city"] if city_meta else payload.city
    city_slug = city_meta["city_slug"] if city_meta else "custom"

    lat = payload.latitude
    lon = payload.longitude
    if lat is None or lon is None:
        parsed = extract_coords_from_url(payload.google_maps_url) or compute_deterministic_coords(
            city_slug, payload.name, payload.address
        )
        if parsed:
            lat, lon = parsed

    location = Location(
        city=city,
        city_slug=city_slug,
        label=payload.label,
        name=payload.name,
        address=payload.address,
        opening_hours=payload.opening_hours,
        phone_number=payload.phone_number,
        website=payload.website,
        google_maps_url=payload.google_maps_url,
        description=payload.description,
        latitude=lat,
        longitude=lon,
        is_catalog=False,
        source_file=None,
    )
    db.add(location)
    db.commit()
    db.refresh(location)
    return location
