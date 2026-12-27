#!/usr/bin/env python3
"""Automated Backend Unit Testing Agent (PA5 Section c.1 & c.3).

Discovers registered backend components from components_manifest.json, verifies
that each test suite includes normal/bva/error test tags (and mocks where
required), executes pytest under branch coverage, computes statement/method/branch
metrics, and updates reports/unit_testing_agent_report.{json,md}.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
BACKEND_DIR = REPO_ROOT / "src" / "backend"
MANIFEST_PATH = REPO_ROOT / "scripts" / "testing_agents" / "components_manifest.json"
REPORTS_DIR = REPO_ROOT / "reports"
COVERAGE_DIR = REPORTS_DIR / "coverage" / "backend-unit"
REPORT_JSON = REPORTS_DIR / "unit_testing_agent_report.json"
REPORT_MD = REPORTS_DIR / "unit_testing_agent_report.md"

sys.path.insert(0, str(REPO_ROOT / "scripts" / "testing_agents"))
from py_coverage_metrics import compute_metrics  # noqa: E402


def _resolve_python() -> str:
    venv_python = BACKEND_DIR / ".venv" / "bin" / "python"
    if venv_python.exists():
        return str(venv_python)
    return sys.executable


def _inspect_test_file(test_path: Path, requires_mocks: bool) -> dict[str, Any]:
    if not test_path.exists():
        return {
            "exists": False,
            "tags": {"normal": False, "bva": False, "error": False},
            "has_mocks": False,
            "valid": False,
        }

    content = test_path.read_text(encoding="utf-8")
    tags = {
        "normal": bool(
            re.search(r"@pytest\.mark\.normal|\[normal\]|_normal\b", content)
        ),
        "bva": bool(re.search(r"@pytest\.mark\.bva|\[bva\]|_bva\b", content)),
        "error": bool(re.search(r"@pytest\.mark\.error|\[error\]|_error\b", content)),
    }
    has_mocks = bool(
        re.search(
            r"unittest\.mock|MagicMock|AsyncMock|\bpatch\(|monkeypatch|dependency_overrides",
            content,
        )
    )
    valid = all(tags.values()) and (has_mocks or not requires_mocks)
    return {
        "exists": True,
        "tags": tags,
        "has_mocks": has_mocks,
        "valid": valid,
    }


def _parse_junit_xml(junit_path: Path) -> list[dict[str, Any]]:
    if not junit_path.exists():
        return []
    tree = ET.parse(junit_path)
    root = tree.getroot()
    cases: list[dict[str, Any]] = []
    for testcase in root.iter("testcase"):
        failure = testcase.find("failure")
        error = testcase.find("error")
        skipped = testcase.find("skipped")
        status = "Passed"
        message = ""
        if failure is not None:
            status = "Failed"
            message = failure.attrib.get("message", "") or (failure.text or "").strip()
        elif error is not None:
            status = "Failed"
            message = error.attrib.get("message", "") or (error.text or "").strip()
        elif skipped is not None:
            status = "Skipped"
            message = skipped.attrib.get("message", "")

        classname = testcase.attrib.get("classname", "")
        name = testcase.attrib.get("name", "")
        cases.append(
            {
                "name": name,
                "suite": classname,
                "time_sec": float(testcase.attrib.get("time", "0") or 0),
                "status": status,
                "message": message[:300] if message else None,
            }
        )
    return cases


def _render_markdown(report: dict[str, Any]) -> str:
    lines: list[str] = [
        "# Trip Fellow — Automated Unit Testing Agent Report",
        "",
        f"- **Generated At (UTC)**: `{report.get('generated_at')}`",
        "",
    ]

    for side in ("backend", "frontend"):
        section = report.get(side)
        if not section:
            continue
        title = "Backend Unit Testing Agent" if side == "backend" else "Frontend Unit Testing Agent"
        cov = section.get("coverage", {})
        stmts = cov.get("statements", {})
        methods = cov.get("methods", {})
        branches = cov.get("branches", {})
        summary = section.get("summary", {})
        lines.extend(
            [
                f"## {title}",
                "",
                f"- **Agent Script**: `{section.get('agent_script')}`",
                f"- **Status**: **{section.get('status')}**",
                f"- **Test Cases**: {summary.get('passed', 0)} Passed / {summary.get('failed', 0)} Failed / {summary.get('total', 0)} Total",
                f"- **Statement Coverage**: `{stmts.get('pct', 0)}%` ({stmts.get('covered', 0)}/{stmts.get('total', 0)}) — Gate `>= 80%`",
                f"- **Method (Function) Coverage**: `{methods.get('pct', 0)}%` ({methods.get('covered', 0)}/{methods.get('total', 0)})",
                f"- **Branch Coverage**: `{branches.get('pct', 0)}%` ({branches.get('covered', 0)}/{branches.get('total', 0)})",
                f"- **HTML Coverage Report**: `{section.get('html_report')}`",
                "",
                "### Registered Components & Tag Verification",
                "",
                "| Component ID | Use Cases | Test Script | Normal | BVA | Error | Mocks | Status |",
                "| --- | --- | --- | :---: | :---: | :---: | :---: | :---: |",
            ]
        )
        for comp in section.get("components", []):
            tags = comp.get("verification", {}).get("tags", {})
            has_mocks = comp.get("verification", {}).get("has_mocks", False)
            comp_status = "PASS" if comp.get("verification", {}).get("valid") else "WARN"
            lines.append(
                f"| `{comp['id']}` | {', '.join(comp.get('use_cases', []))} | `{comp['test_file']}` | "
                f"{'Yes' if tags.get('normal') else 'No'} | "
                f"{'Yes' if tags.get('bva') else 'No'} | "
                f"{'Yes' if tags.get('error') else 'No'} | "
                f"{'Yes' if has_mocks else 'No'} | {comp_status} |"
            )

        lines.extend(
            [
                "",
                "### Executed Test Cases",
                "",
                "| Test Case Name | Suite / Script | Status |",
                "| --- | --- | :---: |",
            ]
        )
        for tc in section.get("test_cases", []):
            lines.append(f"| `{tc['name']}` | `{tc['suite']}` | {tc['status']} |")
        lines.append("")

    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="Run Trip Fellow backend unit testing agent.")
    parser.add_argument(
        "--min-statement-coverage",
        type=float,
        default=80.0,
        help="Minimum required statement coverage percentage.",
    )
    parser.add_argument(
        "--strict-tags",
        action="store_true",
        help="Fail if any registered component misses normal/bva/error tags or required mocks.",
    )
    args = parser.parse_args()

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    components = manifest.get("backend_components", [])

    component_results: list[dict[str, Any]] = []
    test_files: list[str] = []
    tag_failures: list[str] = []

    for comp in components:
        rel_test = comp["test_file"]
        abs_test = BACKEND_DIR / rel_test
        verification = _inspect_test_file(abs_test, bool(comp.get("requires_mocks", False)))
        component_results.append({**comp, "verification": verification})
        if verification["exists"]:
            test_files.append(rel_test)
        if not verification["valid"]:
            tag_failures.append(comp["id"])

    if not test_files:
        print("ERROR: No backend test files found from manifest.", file=sys.stderr)
        return 1

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    COVERAGE_DIR.mkdir(parents=True, exist_ok=True)
    junit_path = REPORTS_DIR / "backend_unit_junit.xml"
    cov_data_file = REPORTS_DIR / ".coverage.backend-unit"
    cov_json_path = COVERAGE_DIR / "coverage.json"
    metrics_json_path = COVERAGE_DIR / "metrics.json"

    python_bin = _resolve_python()
    env = os.environ.copy()
    env["COVERAGE_FILE"] = str(cov_data_file)
    env["PYTHONPATH"] = str(BACKEND_DIR)
    env["ENABLE_SCHEDULER"] = "false"

    if cov_data_file.exists():
        cov_data_file.unlink()

    pytest_cmd = [
        python_bin,
        "-m",
        "coverage",
        "run",
        "--branch",
        "-m",
        "pytest",
        "-v",
        f"--junitxml={junit_path}",
        *test_files,
    ]
    print(f"[backend_unit_agent] Running: {' '.join(pytest_cmd)}")
    proc = subprocess.run(pytest_cmd, cwd=BACKEND_DIR, env=env)

    subprocess.run(
        [python_bin, "-m", "coverage", "report", "-m"],
        cwd=BACKEND_DIR,
        env=env,
        check=False,
    )
    subprocess.run(
        [python_bin, "-m", "coverage", "html", "-d", str(COVERAGE_DIR)],
        cwd=BACKEND_DIR,
        env=env,
        check=False,
    )
    subprocess.run(
        [python_bin, "-m", "coverage", "json", "-o", str(cov_json_path)],
        cwd=BACKEND_DIR,
        env=env,
        check=False,
    )

    metrics = (
        compute_metrics(cov_json_path, BACKEND_DIR)
        if cov_json_path.exists()
        else {
            "statements": {"covered": 0, "total": 0, "pct": 0.0},
            "methods": {"covered": 0, "total": 0, "pct": 0.0},
            "branches": {"covered": 0, "total": 0, "pct": 0.0},
            "files": {},
        }
    )
    metrics_json_path.write_text(json.dumps(metrics, indent=2), encoding="utf-8")

    test_cases = _parse_junit_xml(junit_path)
    passed = sum(1 for tc in test_cases if tc["status"] == "Passed")
    failed = sum(1 for tc in test_cases if tc["status"] == "Failed")
    skipped = sum(1 for tc in test_cases if tc["status"] == "Skipped")

    stmt_pct = metrics["statements"]["pct"]
    cov_ok = stmt_pct >= args.min_statement_coverage
    tags_ok = (not args.strict_tags) or (len(tag_failures) == 0)
    overall_ok = proc.returncode == 0 and failed == 0 and cov_ok and tags_ok

    existing_report: dict[str, Any] = {}
    if REPORT_JSON.exists():
        try:
            existing_report = json.loads(REPORT_JSON.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            existing_report = {}

    existing_report["generated_at"] = datetime.now(UTC).isoformat()
    existing_report["backend"] = {
        "agent_script": "scripts/testing_agents/backend_unit_agent.py",
        "status": "PASSED" if overall_ok else "FAILED",
        "min_statement_coverage": args.min_statement_coverage,
        "summary": {
            "total": len(test_cases),
            "passed": passed,
            "failed": failed,
            "skipped": skipped,
        },
        "coverage": {
            "statements": metrics["statements"],
            "methods": metrics["methods"],
            "branches": metrics["branches"],
        },
        "html_report": "reports/coverage/backend-unit/index.html",
        "components": component_results,
        "tag_warnings": tag_failures,
        "test_cases": test_cases,
    }

    REPORT_JSON.write_text(json.dumps(existing_report, indent=2), encoding="utf-8")
    REPORT_MD.write_text(_render_markdown(existing_report), encoding="utf-8")

    print(
        f"[backend_unit_agent] Tests: {passed}/{len(test_cases)} passed | "
        f"Statements: {stmt_pct}% | Methods: {metrics['methods']['pct']}% | "
        f"Branches: {metrics['branches']['pct']}%"
    )
    if tag_failures:
        print(f"[backend_unit_agent] Tag/mock verification warnings: {tag_failures}")
    if not cov_ok:
        print(
            f"[backend_unit_agent] ERROR: Statement coverage {stmt_pct}% < {args.min_statement_coverage}%",
            file=sys.stderr,
        )
    return 0 if overall_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
