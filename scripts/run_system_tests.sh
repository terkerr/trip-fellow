#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND_DIR="${REPO_ROOT}/src/backend"
FRONTEND_DIR="${REPO_ROOT}/src/frontend"
REPORTS_DIR="${REPO_ROOT}/reports"
BACKEND_COV_DIR="${REPORTS_DIR}/coverage/backend-system"
FRONTEND_COV_DIR="${REPORTS_DIR}/coverage/frontend-system"
BACKEND_PORT="${E2E_BACKEND_PORT:-8011}"
FRONTEND_PORT="${E2E_FRONTEND_PORT:-5179}"

PYTHON_BIN="${BACKEND_DIR}/.venv/bin/python"
if [[ ! -x "$PYTHON_BIN" ]]; then
  PYTHON_BIN="$(command -v python3)"
fi

mkdir -p "$REPORTS_DIR" "$BACKEND_COV_DIR" "$FRONTEND_COV_DIR"
rm -rf "${FRONTEND_DIR}/.nyc_output"
mkdir -p "${FRONTEND_DIR}/.nyc_output"

COV_DATA_FILE="${REPORTS_DIR}/.coverage.backend-system"
rm -f "$COV_DATA_FILE" "${COV_DATA_FILE}".*

TEMP_DB=""
if [[ -n "${SYSTEM_TEST_DATABASE_URL:-}" ]]; then
  TEST_DB_URL="$SYSTEM_TEST_DATABASE_URL"
else
  TEMP_DB="$(mktemp /tmp/tripfellow_e2e_XXXXXX.db)"
  TEST_DB_URL="sqlite+pysqlite:///${TEMP_DB}"
fi

BACKEND_PID=""
FRONTEND_PID=""

cleanup() {
  set +e
  if [[ -n "$FRONTEND_PID" ]] && kill -0 "$FRONTEND_PID" 2>/dev/null; then
    kill -TERM "$FRONTEND_PID" 2>/dev/null || true
    wait "$FRONTEND_PID" 2>/dev/null || true
  fi
  if [[ -n "$BACKEND_PID" ]] && kill -0 "$BACKEND_PID" 2>/dev/null; then
    kill -INT "$BACKEND_PID" 2>/dev/null || true
    for _ in $(seq 1 30); do
      if ! kill -0 "$BACKEND_PID" 2>/dev/null; then
        break
      fi
      sleep 0.25
    done
    if kill -0 "$BACKEND_PID" 2>/dev/null; then
      kill -TERM "$BACKEND_PID" 2>/dev/null || true
      wait "$BACKEND_PID" 2>/dev/null || true
    fi
  fi
  if [[ -n "$TEMP_DB" ]] && [[ -f "$TEMP_DB" ]]; then
    rm -f "$TEMP_DB"
  fi
}
trap cleanup EXIT

echo "=== [1/5] Preparing isolated database & seeding 147 locations ==="
(
  cd "$BACKEND_DIR"
  DATABASE_URL="$TEST_DB_URL" COVERAGE_FILE="$COV_DATA_FILE" PYTHONPATH="$BACKEND_DIR" \
  "$PYTHON_BIN" -c "
import os, coverage
cov = coverage.Coverage(data_file=os.environ['COVERAGE_FILE'], branch=True, source=['app'])
cov.start()
from app.core.database import Base, engine, SessionLocal
import app.models  # noqa: F401
from app.core.seed import seed_locations
Base.metadata.create_all(bind=engine)
with SessionLocal() as db:
    res = seed_locations(db)
    print('Seeded locations:', res)
cov.stop()
cov.save()
"
)

echo "=== [2/5] Starting FastAPI under coverage.py on port ${BACKEND_PORT} ==="
(
  cd "$BACKEND_DIR"
  APP_ENV="test" \
  ENABLE_SCHEDULER="false" \
  DATABASE_URL="$TEST_DB_URL" \
  FRONTEND_URL="http://127.0.0.1:${FRONTEND_PORT}" \
  COVERAGE_FILE="$COV_DATA_FILE" \
  PYTHONPATH="$BACKEND_DIR" \
  "$PYTHON_BIN" -m coverage run --append --branch --source=app -m uvicorn app.main:app \
    --host 127.0.0.1 --port "$BACKEND_PORT" --log-level warning
) >"${REPORTS_DIR}/e2e_backend.log" 2>&1 &
BACKEND_PID=$!

for i in $(seq 1 40); do
  if curl -sf "http://127.0.0.1:${BACKEND_PORT}/api/v1/health" >/dev/null 2>&1; then
    break
  fi
  if ! kill -0 "$BACKEND_PID" 2>/dev/null; then
    echo "ERROR: Backend failed to start. Log:"
    cat "${REPORTS_DIR}/e2e_backend.log"
    exit 1
  fi
  sleep 0.5
done

echo "=== [3/5] Starting Vite frontend with VITE_COVERAGE=true on port ${FRONTEND_PORT} ==="
(
  cd "$FRONTEND_DIR"
  VITE_COVERAGE="true" \
  PORT="$FRONTEND_PORT" \
  VITE_API_PROXY_TARGET="http://127.0.0.1:${BACKEND_PORT}" \
  ./node_modules/.bin/vite --host 127.0.0.1 --port "$FRONTEND_PORT" --strictPort
) >"${REPORTS_DIR}/e2e_frontend.log" 2>&1 &
FRONTEND_PID=$!

for i in $(seq 1 40); do
  if curl -sf "http://127.0.0.1:${FRONTEND_PORT}/" >/dev/null 2>&1; then
    break
  fi
  if ! kill -0 "$FRONTEND_PID" 2>/dev/null; then
    echo "ERROR: Frontend failed to start. Log:"
    cat "${REPORTS_DIR}/e2e_frontend.log"
    exit 1
  fi
  sleep 0.5
done

echo "=== [4/5] Executing Playwright System & UI Tests ==="
PW_EXIT=0
(
  cd "$FRONTEND_DIR"
  E2E_BASE_URL="http://127.0.0.1:${FRONTEND_PORT}" \
  PLAYWRIGHT_COVERAGE="true" \
  VITE_COVERAGE="true" \
  ./node_modules/.bin/playwright test "$@"
) || PW_EXIT=$?

echo "=== [5/5] Flushing backend coverage & generating System Coverage Reports ==="
if [[ -n "$FRONTEND_PID" ]] && kill -0 "$FRONTEND_PID" 2>/dev/null; then
  kill -TERM "$FRONTEND_PID" 2>/dev/null || true
  wait "$FRONTEND_PID" 2>/dev/null || true
  FRONTEND_PID=""
fi
if [[ -n "$BACKEND_PID" ]] && kill -0 "$BACKEND_PID" 2>/dev/null; then
  kill -INT "$BACKEND_PID" 2>/dev/null || true
  for _ in $(seq 1 40); do
    if ! kill -0 "$BACKEND_PID" 2>/dev/null; then
      break
    fi
    sleep 0.25
  done
  BACKEND_PID=""
fi

if [[ -f "$COV_DATA_FILE" ]]; then
  (
    cd "$BACKEND_DIR"
    COVERAGE_FILE="$COV_DATA_FILE" "$PYTHON_BIN" -m coverage report -m
    COVERAGE_FILE="$COV_DATA_FILE" "$PYTHON_BIN" -m coverage html -d "$BACKEND_COV_DIR"
    COVERAGE_FILE="$COV_DATA_FILE" "$PYTHON_BIN" -m coverage json -o "${BACKEND_COV_DIR}/coverage.json"
  )
  "$PYTHON_BIN" "${REPO_ROOT}/scripts/testing_agents/py_coverage_metrics.py" \
    "${BACKEND_COV_DIR}/coverage.json" \
    --backend-root "$BACKEND_DIR" \
    --output "${BACKEND_COV_DIR}/metrics.json"
else
  echo "WARNING: Backend system coverage file not found at $COV_DATA_FILE"
fi

if [[ -d "${FRONTEND_DIR}/.nyc_output" ]] && [[ -n "$(ls -A "${FRONTEND_DIR}/.nyc_output" 2>/dev/null)" ]]; then
  (
    cd "$FRONTEND_DIR"
    ./node_modules/.bin/nyc report
  )
else
  echo "WARNING: No frontend Istanbul coverage files found in ${FRONTEND_DIR}/.nyc_output"
fi

node "${REPO_ROOT}/scripts/testing_agents/system_coverage_report.mjs"

echo ""
echo "=== System Testing Complete ==="
echo "System Test Report (MD):   reports/system_testing_report.md"
echo "System Test Report (JSON): reports/system_testing_report.json"
echo "Backend System Coverage:   reports/coverage/backend-system/index.html"
echo "Frontend System Coverage:  reports/coverage/frontend-system/index.html"

exit "$PW_EXIT"
