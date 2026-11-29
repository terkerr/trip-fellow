#!/bin/sh
set -e

echo "Running database migrations..."
alembic upgrade head

echo "Syncing destination catalog data..."
python -m app.core.seed

echo "Starting Trip Fellow API..."
exec uvicorn app.main:app --host 0.0.0.0 --port 8000
