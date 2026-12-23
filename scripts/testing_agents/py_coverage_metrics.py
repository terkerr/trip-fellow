#!/usr/bin/env python3
"""Compute Statement, Method (Function), and Branch coverage metrics from coverage.py JSON."""

from __future__ import annotations

import argparse
import ast
import json
from pathlib import Path
from typing import Any


def _collect_functions(source_path: Path) -> list[tuple[str, int, int]]:
    """Return list of (qualname, start_line, end_line) for executable functions/methods."""
    try:
        source = source_path.read_text(encoding="utf-8")
        tree = ast.parse(source, filename=str(source_path))
    except (OSError, SyntaxError):
        return []

    functions: list[tuple[str, int, int]] = []

    def visit(node: ast.AST, prefix: str = "") -> None:
        for child in ast.iter_child_nodes(node):
            if isinstance(child, ast.ClassDef):
                visit(child, f"{prefix}{child.name}.")
            elif isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef)):
                end_line = getattr(child, "end_lineno", child.lineno) or child.lineno
                # Skip docstring-only or trivial ellipsis stubs
                body = child.body
                if (
                    len(body) == 1
                    and isinstance(body[0], ast.Expr)
                    and isinstance(body[0].value, ast.Constant)
                    and body[0].value.value is Ellipsis
                ):
                    continue
                functions.append((f"{prefix}{child.name}", child.lineno, end_line))
                visit(child, f"{prefix}{child.name}.")

    visit(tree)
    return functions


def compute_metrics(
    coverage_json_path: Path,
    backend_root: Path,
    exclude_prefixes: list[str] | None = None,
) -> dict[str, Any]:
    """Parse coverage.py JSON output and calculate statement, method, and branch coverage."""
    data = json.loads(coverage_json_path.read_text(encoding="utf-8"))
    files_data: dict[str, Any] = data.get("files", {})
    exclude_prefixes = exclude_prefixes or []

    total_stmts = 0
    covered_stmts = 0
    total_branches = 0
    covered_branches = 0
    total_methods = 0
    covered_methods = 0
    file_metrics: dict[str, Any] = {}

    for rel_path, info in sorted(files_data.items()):
        normalized = rel_path.replace("\\", "/")
        if any(normalized.startswith(prefix) for prefix in exclude_prefixes):
            continue

        summary = info.get("summary", {})
        stmts = int(summary.get("num_statements", 0))
        cov_s = int(summary.get("covered_lines", 0))
        branches = int(summary.get("num_branches", 0))
        cov_b = int(summary.get("covered_branches", 0))

        executed = set(info.get("executed_lines", []))
        missing = set(info.get("missing_lines", []))
        executable = executed | missing

        abs_path = (backend_root / normalized).resolve()
        funcs = _collect_functions(abs_path)
        file_total_m = 0
        file_cov_m = 0
        uncovered_methods: list[str] = []

        for name, start_line, end_line in funcs:
            # Lines strictly inside function body (excluding the `def` header line itself)
            body_exec = {ln for ln in executable if start_line < ln <= end_line}
            if not body_exec:
                # Fallback if single-line function
                body_exec = {ln for ln in executable if start_line <= ln <= end_line}
            if not body_exec:
                continue
            file_total_m += 1
            if body_exec & executed:
                file_cov_m += 1
            else:
                uncovered_methods.append(name)

        total_stmts += stmts
        covered_stmts += cov_s
        total_branches += branches
        covered_branches += cov_b
        total_methods += file_total_m
        covered_methods += file_cov_m

        file_metrics[normalized] = {
            "statements": {
                "covered": cov_s,
                "total": stmts,
                "pct": round((cov_s / stmts * 100.0), 2) if stmts else 100.0,
            },
            "methods": {
                "covered": file_cov_m,
                "total": file_total_m,
                "pct": round((file_cov_m / file_total_m * 100.0), 2)
                if file_total_m
                else 100.0,
                "uncovered": uncovered_methods,
            },
            "branches": {
                "covered": cov_b,
                "total": branches,
                "pct": round((cov_b / branches * 100.0), 2) if branches else 100.0,
            },
        }

    return {
        "statements": {
            "covered": covered_stmts,
            "total": total_stmts,
            "pct": round((covered_stmts / total_stmts * 100.0), 2)
            if total_stmts
            else 100.0,
        },
        "methods": {
            "covered": covered_methods,
            "total": total_methods,
            "pct": round((covered_methods / total_methods * 100.0), 2)
            if total_methods
            else 100.0,
        },
        "branches": {
            "covered": covered_branches,
            "total": total_branches,
            "pct": round((covered_branches / total_branches * 100.0), 2)
            if total_branches
            else 100.0,
        },
        "files": file_metrics,
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Compute statement, method, and branch coverage from coverage.py JSON."
    )
    parser.add_argument("coverage_json", type=Path)
    parser.add_argument("--backend-root", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument(
        "--exclude-prefix",
        action="append",
        default=[],
        help="File path prefix to exclude (e.g. app/expenses/)",
    )
    args = parser.parse_args()

    metrics = compute_metrics(
        args.coverage_json,
        args.backend_root,
        exclude_prefixes=args.exclude_prefix,
    )
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    print(
        f"Backend coverage -> Statements: {metrics['statements']['pct']}% "
        f"({metrics['statements']['covered']}/{metrics['statements']['total']}), "
        f"Methods: {metrics['methods']['pct']}% "
        f"({metrics['methods']['covered']}/{metrics['methods']['total']}), "
        f"Branches: {metrics['branches']['pct']}% "
        f"({metrics['branches']['covered']}/{metrics['branches']['total']})"
    )


if __name__ == "__main__":
    main()
