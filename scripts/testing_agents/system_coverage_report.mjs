#!/usr/bin/env node
/**
 * Automated System & UI Testing Coverage Report Generator (PA5 Section c.2, c.3, c.4).
 *
 * Reads:
 *  - src/frontend/e2e/functional_coverage_map.json
 *  - reports/playwright_results.json
 *  - reports/coverage/backend-system/metrics.json
 *  - reports/coverage/frontend-system/coverage-summary.json
 *
 * Computes:
 *  Functional coverage = (tested features / total features) * 100%
 *  and summarizes Backend + Frontend System Testing code/method/branch coverage.
 *
 * Writes:
 *  - reports/system_testing_report.json
 *  - reports/system_testing_report.md
 */

import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, "../..")
const REPORTS_DIR = path.join(REPO_ROOT, "reports")
const MAP_PATH = path.join(
  REPO_ROOT,
  "src/frontend/e2e/functional_coverage_map.json",
)
const PLAYWRIGHT_JSON = path.join(REPORTS_DIR, "playwright_results.json")
const BACKEND_METRICS = path.join(
  REPORTS_DIR,
  "coverage/backend-system/metrics.json",
)
const FRONTEND_SUMMARY = path.join(
  REPORTS_DIR,
  "coverage/frontend-system/coverage-summary.json",
)
const OUT_JSON = path.join(REPORTS_DIR, "system_testing_report.json")
const OUT_MD = path.join(REPORTS_DIR, "system_testing_report.md")

function collectPlaywrightSpecs(suite, out = []) {
  for (const spec of suite.specs || []) {
    const title = spec.title || ""
    const tests = spec.tests || []
    let status = "Skipped"
    for (const t of tests) {
      const results = t.results || []
      const last = results[results.length - 1]
      if (last?.status === "passed") status = "Passed"
      else if (last?.status === "failed" || last?.status === "timedOut") {
        status = "Failed"
        break
      }
    }
    out.push({
      title,
      file: spec.file || suite.file || "",
      status,
    })
  }
  for (const child of suite.suites || []) {
    collectPlaywrightSpecs(child, out)
  }
  return out
}

function main() {
  const mapData = JSON.parse(fs.readFileSync(MAP_PATH, "utf-8"))
  const minScenarios = mapData.minimum_scenarios_per_uc || 5

  let executedSpecs = []
  if (fs.existsSync(PLAYWRIGHT_JSON)) {
    const pw = JSON.parse(fs.readFileSync(PLAYWRIGHT_JSON, "utf-8"))
    for (const suite of pw.suites || []) {
      collectPlaywrightSpecs(suite, executedSpecs)
    }
  }

  const specByScenarioId = new Map()
  for (const spec of executedSpecs) {
    const match = spec.title.match(/\[(E2E-[A-Z0-9._-]+)\]/i)
    if (match) {
      specByScenarioId.set(match[1].toUpperCase(), spec)
    }
  }

  const totalFeatures = mapData.use_cases.length
  let testedFeatures = 0
  let implementedFeatures = 0
  let totalMappedScenarios = 0
  let totalPassedScenarios = 0
  let totalFailedScenarios = 0

  const ucReports = mapData.use_cases.map((uc) => {
    if (uc.status === "implemented") implementedFeatures++
    const scenarios = (uc.scenarios || []).map((entry) => {
      const id = typeof entry === "string" ? entry : entry.id
      const title = typeof entry === "string" ? entry : entry.title
      const file = typeof entry === "string" ? "" : entry.file || ""
      const exec = specByScenarioId.get(id.toUpperCase())
      const status = exec ? exec.status : "Not Run"
      if (status === "Passed") totalPassedScenarios++
      if (status === "Failed") totalFailedScenarios++
      return {
        id,
        title,
        file: exec?.file || file,
        status,
      }
    })
    totalMappedScenarios += scenarios.length
    const passedCount = scenarios.filter((s) => s.status === "Passed").length
    const isTested = scenarios.length >= minScenarios && passedCount >= minScenarios
    if (isTested) testedFeatures++
    return {
      ...uc,
      scenario_count: scenarios.length,
      passed_count: passedCount,
      meets_min_scenarios: isTested,
      scenarios,
    }
  })

  const functionalCoveragePct =
    totalFeatures > 0
      ? Number(((testedFeatures / totalFeatures) * 100).toFixed(2))
      : 0

  let backendCoverage = {
    statements: { covered: 0, total: 0, pct: 0 },
    methods: { covered: 0, total: 0, pct: 0 },
    branches: { covered: 0, total: 0, pct: 0 },
  }
  if (fs.existsSync(BACKEND_METRICS)) {
    const b = JSON.parse(fs.readFileSync(BACKEND_METRICS, "utf-8"))
    backendCoverage = {
      statements: b.statements,
      methods: b.methods,
      branches: b.branches,
    }
  }

  let frontendCoverage = {
    statements: { covered: 0, total: 0, pct: 0 },
    methods: { covered: 0, total: 0, pct: 0 },
    branches: { covered: 0, total: 0, pct: 0 },
  }
  if (fs.existsSync(FRONTEND_SUMMARY)) {
    const f = JSON.parse(fs.readFileSync(FRONTEND_SUMMARY, "utf-8")).total || {}
    frontendCoverage = {
      statements: {
        covered: f.statements?.covered ?? 0,
        total: f.statements?.total ?? 0,
        pct: f.statements?.pct ?? 0,
      },
      methods: {
        covered: f.functions?.covered ?? 0,
        total: f.functions?.total ?? 0,
        pct: f.functions?.pct ?? 0,
      },
      branches: {
        covered: f.branches?.covered ?? 0,
        total: f.branches?.total ?? 0,
        pct: f.branches?.pct ?? 0,
      },
    }
  }

  const report = {
    generated_at: new Date().toISOString(),
    functional_coverage: {
      tested_features: testedFeatures,
      implemented_features: implementedFeatures,
      total_features: totalFeatures,
      pct: functionalCoveragePct,
      formula: "(tested_features / total_features) * 100",
      target_pct: mapData.target_functional_coverage_pct || 80,
      minimum_scenarios_per_uc: minScenarios,
    },
    playwright_summary: {
      executed_total: executedSpecs.length,
      passed: executedSpecs.filter((s) => s.status === "Passed").length,
      failed: executedSpecs.filter((s) => s.status === "Failed").length,
      mapped_scenarios: totalMappedScenarios,
      mapped_passed: totalPassedScenarios,
      mapped_failed: totalFailedScenarios,
    },
    code_coverage: {
      backend_system: {
        ...backendCoverage,
        html_report: "reports/coverage/backend-system/index.html",
      },
      frontend_system: {
        ...frontendCoverage,
        html_report: "reports/coverage/frontend-system/index.html",
      },
    },
    use_cases: ucReports,
  }

  fs.mkdirSync(REPORTS_DIR, { recursive: true })
  fs.writeFileSync(OUT_JSON, JSON.stringify(report, null, 2), "utf-8")

  const md = [
    "# Trip Fellow — Automated System & UI Testing Report",
    "",
    `- **Generated At (UTC)**: \`${report.generated_at}\``,
    `- **Functional Coverage**: \`${functionalCoveragePct}%\` (${testedFeatures}/${totalFeatures} UCs with >= ${minScenarios} passing automated scenarios; implemented in current milestone: ${implementedFeatures}/${totalFeatures})`,
    `- **Playwright Executed Tests**: ${report.playwright_summary.passed} Passed / ${report.playwright_summary.failed} Failed / ${report.playwright_summary.executed_total} Total`,
    "",
    "## System Testing Code Coverage (Separate from Unit Testing)",
    "",
    "| Layer | Statement Coverage (Gate >= 80%) | Method (Function) Coverage | Branch Coverage | HTML Report |",
    "| --- | :---: | :---: | :---: | --- |",
    `| **Backend (FastAPI + coverage.py)** | \`${backendCoverage.statements.pct}%\` (${backendCoverage.statements.covered}/${backendCoverage.statements.total}) | \`${backendCoverage.methods.pct}%\` (${backendCoverage.methods.covered}/${backendCoverage.methods.total}) | \`${backendCoverage.branches.pct}%\` (${backendCoverage.branches.covered}/${backendCoverage.branches.total}) | \`reports/coverage/backend-system/index.html\` |`,
    `| **Frontend (Vite Istanbul + NYC)** | \`${frontendCoverage.statements.pct}%\` (${frontendCoverage.statements.covered}/${frontendCoverage.statements.total}) | \`${frontendCoverage.methods.pct}%\` (${frontendCoverage.methods.covered}/${frontendCoverage.methods.total}) | \`${frontendCoverage.branches.pct}%\` (${frontendCoverage.branches.covered}/${frontendCoverage.branches.total}) | \`reports/coverage/frontend-system/index.html\` |`,
    "",
    "## Use Case Functional Coverage Matrix (UC 2.1 to UC 2.25)",
    "",
    "| UC ID | Use Case | Owner | Milestone Status | Mapped Scenarios | Passed | Meets >= 5 |",
    "| --- | --- | --- | --- | :---: | :---: | :---: |",
    ...ucReports.map(
      (uc) =>
        `| ${uc.id} | ${uc.name} | ${uc.owner} | ${uc.status} | ${uc.scenario_count} | ${uc.passed_count} | ${uc.meets_min_scenarios ? "Yes" : "No"} |`,
    ),
    "",
  ].join("\n")

  fs.writeFileSync(OUT_MD, md, "utf-8")

  console.log(
    `[system_coverage_report] Functional coverage: ${functionalCoveragePct}% (${testedFeatures}/${totalFeatures} UCs) | ` +
      `Backend System Stmts: ${backendCoverage.statements.pct}% | Frontend System Stmts: ${frontendCoverage.statements.pct}%`,
  )
}

main()
