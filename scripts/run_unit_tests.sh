#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

PYTHON_BIN="${REPO_ROOT}/src/backend/.venv/bin/python"
if [[ ! -x "$PYTHON_BIN" ]]; then
  PYTHON_BIN="$(command -v python3)"
fi

MIN_COV="${MIN_UNIT_STATEMENT_COVERAGE:-80}"
STRICT_FLAG=""
if [[ "${STRICT_UNIT_TAGS:-false}" == "true" ]]; then
  STRICT_FLAG="--strict-tags"
fi

echo "=== [1/2] Running Backend Unit Testing Agent ==="
"$PYTHON_BIN" scripts/testing_agents/backend_unit_agent.py \
  --min-statement-coverage "$MIN_COV" $STRICT_FLAG

echo ""
echo "=== [2/2] Running Frontend Unit Testing Agent ==="
node scripts/testing_agents/frontend_unit_agent.mjs \
  --min-statement-coverage "$MIN_COV" $STRICT_FLAG

echo ""
echo "=== Unit Testing Complete ==="
echo "Combined Report (MD):  reports/unit_testing_agent_report.md"
echo "Combined Report (JSON): reports/unit_testing_agent_report.json"
echo "Backend Unit Coverage:  reports/coverage/backend-unit/index.html"
echo "Frontend Unit Coverage: reports/coverage/frontend-unit/index.html"
