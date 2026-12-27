"""Coordinate precedence and address-based catalog fallback."""
import json
import math
from unittest.mock import patch

import pytest

from app.core import seed


@pytest.mark.normal
@pytest.mark.bva
def test_catalog_coordinates():
    rows = seed.load_catalog_records()
    by_key = {(r["source_file"], r["name"]): r for r in rows}
    assert len(by_key) == len(rows) == 147
    estimated = seed.catalog_estimates()
    for meta in seed.CITY_CATALOG:
        filename = meta["filename"]
        for item in json.loads((seed.DATA_DIR / filename).read_text("utf-8")):
            row = by_key[filename, item["name"]]
            coords = row["latitude"], row["longitude"]
            if item["latitude"] is not None:
                assert coords == (item["latitude"], item["longitude"])
                assert (row["city_slug"], row["name"]) not in estimated
            else:
                hint = item["coordinate_hint"]
                assert (row["city_slug"], row["name"]) in estimated
                dx = (coords[1] - hint["longitude"]) * math.cos(math.radians(coords[0]))
                dy = coords[0] - hint["latitude"]
                assert math.hypot(dx, dy) * 111_320 < 18
    assert len(estimated) == 29


@pytest.mark.error
def test_explicit_and_url_pairs_never_hash(tmp_path):
    points = [
        {"name": "explicit", "latitude": 11.11111111, "longitude": 108.5,
         "google_maps_url": "https://maps.google.com/?q=11.0,108.0"},
        {"name": "short", "lat": 11.75, "long": 108.1},
        {"name": "missing one", "latitude": 20, "google_maps_url": "https://maps.google.com/?query=11.7%2C108.3"},
        {"name": "poi", "google_maps_url": "https://maps.google.com/@10.1,110.1/!3d11.6!4d108.2"},
        {"name": "range", "latitude": 100, "longitude": 181, "google_maps_url": "https://maps.google.com/?q=11.9,108.5"},
    ]
    (tmp_path / "DaLat.json").write_text(json.dumps(points))
    with patch.object(seed, "compute_deterministic_coords", side_effect=AssertionError):
        rows = seed.load_catalog_records(tmp_path)
    assert [(r["latitude"], r["longitude"]) for r in rows] == [
        (11.11111111, 108.5), (11.75, 108.1), (11.7, 108.3), (11.6, 108.2), (11.9, 108.5),
    ]
