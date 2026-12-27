import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { test as base, expect, type Page } from "@playwright/test"

const COVERAGE_ENABLED =
  process.env.PLAYWRIGHT_COVERAGE === "true" ||
  process.env.VITE_COVERAGE === "true"
const NYC_OUTPUT_DIR = path.resolve(process.cwd(), ".nyc_output")

async function dumpPageCoverage(page: Page, label: string): Promise<void> {
  if (!COVERAGE_ENABLED || page.isClosed()) return
  try {
    const coverage = await page.evaluate(() => {
      return (window as unknown as { __coverage__?: Record<string, unknown> })
        .__coverage__
    })
    if (!coverage || Object.keys(coverage).length === 0) return
    fs.mkdirSync(NYC_OUTPUT_DIR, { recursive: true })
    const safeLabel = label.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 60)
    const filename = `cov-${safeLabel}-${crypto.randomUUID()}.json`
    fs.writeFileSync(
      path.join(NYC_OUTPUT_DIR, filename),
      JSON.stringify(coverage),
      "utf-8",
    )
  } catch {
    // Ignore evaluation failures if page navigated to about:blank or closed
  }
}

export async function attachCoverageToContext(
  context: import("@playwright/test").BrowserContext,
  label: string,
): Promise<void> {
  // Prevent external Google Fonts requests from stalling Playwright 'load' events in local/offline tests
  await context.route(/fonts\.(googleapis|gstatic)\.com/i, (route) =>
    route.abort(),
  )

  if (!COVERAGE_ENABLED) return

  await context.addInitScript(() => {
    window.addEventListener("beforeunload", () => {
      const cov = (window as unknown as { __coverage__?: unknown }).__coverage__
      if (cov) {
        try {
          ;(
            window as unknown as {
              __collectIstanbulCoverage?: (data: string) => void
            }
          ).__collectIstanbulCoverage?.(JSON.stringify(cov))
        } catch {
          // ignore
        }
      }
    })
  })

  await context.exposeFunction(
    "__collectIstanbulCoverage",
    (coverageJson: string) => {
      if (!coverageJson) return
      fs.mkdirSync(NYC_OUTPUT_DIR, { recursive: true })
      const filename = `cov-unload-${crypto.randomUUID()}.json`
      fs.writeFileSync(
        path.join(NYC_OUTPUT_DIR, filename),
        coverageJson,
        "utf-8",
      )
    },
  )

  const origClose = context.close.bind(context)
  let dumped = false
  context.close = (async (...args: Parameters<typeof origClose>) => {
    if (!dumped) {
      dumped = true
      for (const page of context.pages()) {
        await dumpPageCoverage(page, label)
      }
    }
    return origClose(...args)
  }) as typeof context.close
}

export const test = base.extend({
  context: async ({ context, browser }, use, testInfo) => {
    await attachCoverageToContext(context, testInfo.title)
    const origNewContext = browser.newContext.bind(browser)
    browser.newContext = (async (...args: Parameters<typeof origNewContext>) => {
      const ctx = await origNewContext(...args)
      await attachCoverageToContext(ctx, `${testInfo.title}-peer`)
      return ctx
    }) as typeof browser.newContext
    try {
      await use(context)
    } finally {
      browser.newContext = origNewContext
      if (COVERAGE_ENABLED) {
        for (const page of context.pages()) {
          await dumpPageCoverage(page, testInfo.title)
        }
      }
    }
  },
})

export { expect }
