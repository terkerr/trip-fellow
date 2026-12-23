#!/usr/bin/env node
/**
 * Automated Frontend Unit Testing Agent (PA5 Section c.1 & c.3).
 *
 * Discovers registered frontend components from components_manifest.json,
 * verifies normal/BVA/error test tags and mocks, runs Vitest with V8 coverage
 * (statements, functions/methods, branches), and updates
 * reports/unit_testing_agent_report.{json,md}.
 */

import fs from "node:fs"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, "../..")
const FRONTEND_DIR = path.join(REPO_ROOT, "src/frontend")
const MANIFEST_PATH = path.join(
  REPO_ROOT,
  "scripts/testing_agents/components_manifest.json",
)
const REPORTS_DIR = path.join(REPO_ROOT, "reports")
const COVERAGE_DIR = path.join(REPORTS_DIR, "coverage/frontend-unit")
const VITEST_JSON = path.join(REPORTS_DIR, "frontend_unit_results.json")
const REPORT_JSON = path.join(REPORTS_DIR, "unit_testing_agent_report.json")
const REPORT_MD = path.join(REPORTS_DIR, "unit_testing_agent_report.md")

const minStmtArgIdx = process.argv.indexOf("--min-statement-coverage")
const MIN_STATEMENT_COVERAGE =
  minStmtArgIdx !== -1 ? Number(process.argv[minStmtArgIdx + 1]) : 80
const STRICT_TAGS = process.argv.includes("--strict-tags")

function inspectTestFile(absPath, requiresMocks) {
  if (!fs.existsSync(absPath)) {
    return {
      exists: false,
      tags: { normal: false, bva: false, error: false },
      has_mocks: false,
      valid: false,
    }
  }
  const content = fs.readFileSync(absPath, "utf-8")
  const tags = {
    normal: /\[normal\]/i.test(content),
    bva: /\[bva\]/i.test(content),
    error: /\[error\]/i.test(content),
  }
  const hasMocks = /\bvi\.(mock|spyOn|fn|stubGlobal)\b/.test(content)
  return {
    exists: true,
    tags,
    has_mocks: hasMocks,
    valid: tags.normal && tags.bva && tags.error && (hasMocks || !requiresMocks),
  }
}

function renderMarkdown(report) {
  const lines = [
    "# Trip Fellow — Automated Unit Testing Agent Report",
    "",
    `- **Generated At (UTC)**: \`${report.generated_at}\``,
    "",
  ]

  for (const side of ["backend", "frontend"]) {
    const section = report[side]
    if (!section) continue
    const title =
      side === "backend"
        ? "Backend Unit Testing Agent"
        : "Frontend Unit Testing Agent"
    const cov = section.coverage || {}
    const stmts = cov.statements || {}
    const methods = cov.methods || {}
    const branches = cov.branches || {}
    const summary = section.summary || {}
    lines.push(
      `## ${title}`,
      "",
      `- **Agent Script**: \`${section.agent_script}\``,
      `- **Status**: **${section.status}**`,
      `- **Test Cases**: ${summary.passed || 0} Passed / ${summary.failed || 0} Failed / ${summary.total || 0} Total`,
      `- **Statement Coverage**: \`${stmts.pct ?? 0}%\` (${stmts.covered ?? 0}/${stmts.total ?? 0}) — Gate \`>= 80%\``,
      `- **Method (Function) Coverage**: \`${methods.pct ?? 0}%\` (${methods.covered ?? 0}/${methods.total ?? 0})`,
      `- **Branch Coverage**: \`${branches.pct ?? 0}%\` (${branches.covered ?? 0}/${branches.total ?? 0})`,
      `- **HTML Coverage Report**: \`${section.html_report}\``,
      "",
      "### Registered Components & Tag Verification",
      "",
      "| Component ID | Use Cases | Test Script | Normal | BVA | Error | Mocks | Status |",
      "| --- | --- | --- | :---: | :---: | :---: | :---: | :---: |",
    )
    for (const comp of section.components || []) {
      const tags = comp.verification?.tags || {}
      const hasMocks = Boolean(comp.verification?.has_mocks)
      const compStatus = comp.verification?.valid ? "PASS" : "WARN"
      lines.push(
        `| \`${comp.id}\` | ${(comp.use_cases || []).join(", ")} | \`${comp.test_file}\` | ` +
          `${tags.normal ? "Yes" : "No"} | ${tags.bva ? "Yes" : "No"} | ` +
          `${tags.error ? "Yes" : "No"} | ${hasMocks ? "Yes" : "No"} | ${compStatus} |`,
      )
    }
    lines.push(
      "",
      "### Executed Test Cases",
      "",
      "| Test Case Name | Suite / Script | Status |",
      "| --- | --- | :---: |",
    )
    for (const tc of section.test_cases || []) {
      lines.push(`| \`${tc.name}\` | \`${tc.suite}\` | ${tc.status} |`)
    }
    lines.push("")
  }
  return lines.join("\n")
}

function main() {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf-8"))
  const components = manifest.frontend_components || []

  const componentResults = []
  const testFiles = []
  const tagWarnings = []

  for (const comp of components) {
    const absPath = path.join(FRONTEND_DIR, comp.test_file)
    const verification = inspectTestFile(absPath, Boolean(comp.requires_mocks))
    componentResults.push({ ...comp, verification })
    if (verification.exists) {
      testFiles.push(comp.test_file)
    }
    if (!verification.valid) {
      tagWarnings.push(comp.id)
    }
  }

  if (testFiles.length === 0) {
    console.error("[frontend_unit_agent] ERROR: No frontend test files found.")
    process.exit(1)
  }

  fs.mkdirSync(REPORTS_DIR, { recursive: true })
  fs.mkdirSync(COVERAGE_DIR, { recursive: true })

  const vitestBin = path.join(FRONTEND_DIR, "node_modules/.bin/vitest")
  const args = [
    "run",
    "--coverage",
    "--reporter=verbose",
    "--reporter=json",
    `--outputFile=${VITEST_JSON}`,
    ...testFiles,
  ]

  console.log(`[frontend_unit_agent] Running: ${vitestBin} ${args.join(" ")}`)
  const proc = spawnSync(vitestBin, args, {
    cwd: FRONTEND_DIR,
    stdio: "inherit",
    env: { ...process.env },
  })

  const testCases = []
  let passed = 0
  let failed = 0
  let skipped = 0

  if (fs.existsSync(VITEST_JSON)) {
    const raw = JSON.parse(fs.readFileSync(VITEST_JSON, "utf-8"))
    for (const fileResult of raw.testResults || []) {
      const relSuite = path.relative(FRONTEND_DIR, fileResult.name || "")
      for (const assertion of fileResult.assertionResults || []) {
        const status =
          assertion.status === "passed"
            ? "Passed"
            : assertion.status === "failed"
              ? "Failed"
              : "Skipped"
        if (status === "Passed") passed++
        else if (status === "Failed") failed++
        else skipped++
        testCases.push({
          name: assertion.fullName || assertion.title,
          suite: relSuite,
          status,
        })
      }
    }
  }

  const covSummaryPath = path.join(COVERAGE_DIR, "coverage-summary.json")
  let coverage = {
    statements: { covered: 0, total: 0, pct: 0 },
    methods: { covered: 0, total: 0, pct: 0 },
    branches: { covered: 0, total: 0, pct: 0 },
  }
  if (fs.existsSync(covSummaryPath)) {
    const covRaw = JSON.parse(fs.readFileSync(covSummaryPath, "utf-8"))
    const total = covRaw.total || {}
    coverage = {
      statements: {
        covered: total.statements?.covered ?? 0,
        total: total.statements?.total ?? 0,
        pct: total.statements?.pct ?? 0,
      },
      methods: {
        covered: total.functions?.covered ?? 0,
        total: total.functions?.total ?? 0,
        pct: total.functions?.pct ?? 0,
      },
      branches: {
        covered: total.branches?.covered ?? 0,
        total: total.branches?.total ?? 0,
        pct: total.branches?.pct ?? 0,
      },
    }
  }

  const stmtPct = coverage.statements.pct
  const covOk = stmtPct >= MIN_STATEMENT_COVERAGE
  const tagsOk = !STRICT_TAGS || tagWarnings.length === 0
  const overallOk = proc.status === 0 && failed === 0 && covOk && tagsOk

  let existingReport = {}
  if (fs.existsSync(REPORT_JSON)) {
    try {
      existingReport = JSON.parse(fs.readFileSync(REPORT_JSON, "utf-8"))
    } catch {
      existingReport = {}
    }
  }

  existingReport.generated_at = new Date().toISOString()
  existingReport.frontend = {
    agent_script: "scripts/testing_agents/frontend_unit_agent.mjs",
    status: overallOk ? "PASSED" : "FAILED",
    min_statement_coverage: MIN_STATEMENT_COVERAGE,
    summary: {
      total: testCases.length,
      passed,
      failed,
      skipped,
    },
    coverage,
    html_report: "reports/coverage/frontend-unit/index.html",
    components: componentResults,
    tag_warnings: tagWarnings,
    test_cases: testCases,
  }

  fs.writeFileSync(REPORT_JSON, JSON.stringify(existingReport, null, 2), "utf-8")
  fs.writeFileSync(REPORT_MD, renderMarkdown(existingReport), "utf-8")

  console.log(
    `[frontend_unit_agent] Tests: ${passed}/${testCases.length} passed | ` +
      `Statements: ${stmtPct}% | Methods: ${coverage.methods.pct}% | ` +
      `Branches: ${coverage.branches.pct}%`,
  )
  if (tagWarnings.length > 0) {
    console.log(`[frontend_unit_agent] Tag/mock verification warnings: ${tagWarnings.join(", ")}`)
  }
  if (!covOk) {
    console.error(
      `[frontend_unit_agent] ERROR: Statement coverage ${stmtPct}% < ${MIN_STATEMENT_COVERAGE}%`,
    )
  }
  process.exit(overallOk ? 0 : 1)
}

main()
