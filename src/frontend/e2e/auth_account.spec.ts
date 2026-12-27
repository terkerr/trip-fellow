import { expect, test } from "./fixtures/coverage"
import type { Page } from "@playwright/test"

function uniqueEmail(prefix: string): string {
  return `${prefix}.${Date.now()}.${Math.floor(Math.random() * 10000)}@tripfellow.vn`
}

async function registerViaUi(
  page: Page,
  {
    fullName = "Lê Trần Quang Huy",
    email = uniqueEmail("traveler"),
    password = "Password123!",
  }: { fullName?: string; email?: string; password?: string } = {},
) {
  await page.goto("/register")
  await page.getByPlaceholder("How should we call you?").fill(fullName)
  await page.getByPlaceholder("you@example.com").fill(email)
  await page.getByPlaceholder("At least 8 characters").fill(password)
  await page.getByRole("button", { name: /Create my account/i }).click()

  await expect(page).toHaveURL(/\/dashboard/)
  return { fullName, email, password }
}

test.describe("UC 2.1 — Register account via Email", () => {
  test("[E2E-UC2.1-01] Register new user and enter dashboard immediately", async ({
    page,
  }) => {
    const email = uniqueEmail("uc21.ok")
    await registerViaUi(page, {
      fullName: "Lê Trần Quang Huy",
      email,
    })
    await expect(page.getByText(/The whole adventure, at a glance/i)).toBeVisible()
  })

  test("[E2E-UC2.1-02] Reject duplicate email registration (case-insensitive) with Sign in link", async ({
    page,
  }) => {
    const { email } = await registerViaUi(page, {
      email: uniqueEmail("uc21.dup"),
    })
    // Sign out first
    await page.getByRole("button", { name: /Open account menu/i }).click()
    await page.getByRole("button", { name: /^Sign Out$/i }).click()
    await page.getByRole("button", { name: /Sign Out Now/i }).click()
    await expect(page).toHaveURL(/\/login/)

    await page.goto("/register")
    await page.getByPlaceholder("How should we call you?").fill("Duplicate User")
    await page.getByPlaceholder("you@example.com").fill(email.toUpperCase())
    await page.getByPlaceholder("At least 8 characters").fill("Password123!")
    await page.getByRole("button", { name: /Create my account/i }).click()

    await expect(page.getByRole("alert")).toContainText(/already exists/i)
    await expect(page.getByRole("link", { name: /Sign in instead/i })).toBeVisible()
  })

  test("[E2E-UC2.1-03] Reject short 7-char password and blank full name via client validation", async ({
    page,
  }) => {
    await page.goto("/register")
    await page.getByPlaceholder("How should we call you?").fill("   ")
    await page.getByPlaceholder("you@example.com").fill("bad-email")
    await page.getByPlaceholder("At least 8 characters").fill("1234567")
    await page.getByRole("button", { name: /Create my account/i }).click()

    await expect(page.getByText(/Please enter your full name/i)).toBeVisible()
    await expect(page.getByText(/Please enter a valid email address/i)).toBeVisible()
    await expect(page.getByText(/Use at least 8 characters/i)).toBeVisible()
  })
})

test.describe("UC 2.2 — Log In", () => {
  test("[E2E-UC2.2-01] Log in with valid credentials and set HTTP-only session cookie", async ({
    page,
    context,
  }) => {
    const { email, password } = await registerViaUi(page, {
      email: uniqueEmail("uc22.login"),
    })
    await page.getByRole("button", { name: /Open account menu/i }).click()
    await page.getByRole("button", { name: /^Sign Out$/i }).click()
    await page.getByRole("button", { name: /Sign Out Now/i }).click()
    await expect(page).toHaveURL(/\/login/)

    await page.getByPlaceholder("you@example.com").fill(email)
    await page.getByPlaceholder("Enter your password").fill(password)
    await page.getByRole("button", { name: /Sign in to workspace/i }).click()
    await expect(page).toHaveURL(/\/dashboard/)

    const cookies = await context.cookies()
    const sessionCookie = cookies.find((c) => c.name === "tripfellow_session")
    expect(sessionCookie).toBeDefined()
    expect(sessionCookie?.httpOnly).toBe(true)
  })

  test("[E2E-UC2.2-02] Reject invalid password without enumeration and clear password input", async ({
    page,
  }) => {
    const { email } = await registerViaUi(page, {
      email: uniqueEmail("uc22.badpw"),
    })
    await page.getByRole("button", { name: /Open account menu/i }).click()
    await page.getByRole("button", { name: /^Sign Out$/i }).click()
    await page.getByRole("button", { name: /Sign Out Now/i }).click()

    await page.getByPlaceholder("you@example.com").fill(email)
    const pwInput = page.getByPlaceholder("Enter your password")
    await pwInput.fill("WrongPassword99!")
    await page.getByRole("button", { name: /Sign in to workspace/i }).click()

    await expect(page.getByRole("alert")).toContainText(/Invalid email or password/i)
    await expect(pwInput).toHaveValue("")
  })

  test("[E2E-UC2.2-03] Validate blank email and blank password on Login form", async ({
    page,
  }) => {
    await page.goto("/login")
    await page.getByRole("button", { name: /Sign in to workspace/i }).click()
    await expect(page.getByText(/Please enter a valid email address/i)).toBeVisible()
    await expect(page.getByText(/Please enter your password/i)).toBeVisible()
  })

  test("[E2E-UC2.2-04] Display disabled Google OAuth button with configuration notice when unconfigured", async ({
    page,
  }) => {
    await page.goto("/login")
    const googleBtn = page.getByRole("button", { name: /Continue with Google/i })
    await expect(googleBtn).toBeDisabled()
    await expect(page.getByText(/Google Login is not configured/i)).toBeVisible()
  })

  test("[E2E-UC2.2-05] Redirect unauthenticated /dashboard to /login", async ({
    page,
  }) => {
    await page.goto("/dashboard")
    await expect(page).toHaveURL(/\/login/)
    await expect(page.getByRole("heading", { name: /Welcome to Trip Fellow/i })).toBeVisible()
  })
})

test.describe("UC 2.7 — View Profile Information", () => {
  test("[E2E-UC2.7-01] Display authenticated user Full Name, Email, and Verified badge", async ({
    page,
  }) => {
    const { fullName, email } = await registerViaUi(page, {
      fullName: "Lê Trần Quang Huy",
      email: uniqueEmail("uc27.view"),
    })
    await page.goto("/profile")
    await expect(page.getByRole("heading", { name: fullName })).toBeVisible()
    await expect(page.getByText(email)).toBeVisible()
    await expect(page.getByText("Verified", { exact: true })).toBeVisible()
  })

  test("[E2E-UC2.7-02] Display real member join month and year from created_at", async ({
    page,
  }) => {
    await registerViaUi(page, { email: uniqueEmail("uc27.date") })
    await page.goto("/profile")
    const expectedMonthYear = new Intl.DateTimeFormat("en-US", {
      month: "long",
      year: "numeric",
    }).format(new Date())
    await expect(
      page.getByText(new RegExp(`Fellow traveler since ${expectedMonthYear}`, "i")),
    ).toBeVisible()
  })

  test("[E2E-UC2.7-03] Render initials avatar fallback when avatar_url is null", async ({
    page,
  }) => {
    await registerViaUi(page, {
      fullName: "Minh Tuan",
      email: uniqueEmail("uc27.avatar"),
    })
    await page.goto("/profile")
    await expect(page.locator(".profile-summary .avatar")).toHaveText("MT")
  })

  test("[E2E-UC2.7-04] Redirect unauthenticated user accessing /profile to /login", async ({
    page,
  }) => {
    await page.goto("/profile")
    await expect(page).toHaveURL(/\/login/)
  })

  test("[E2E-UC2.7-05] Render /profile cleanly on 390x844 mobile viewport without horizontal overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await registerViaUi(page, { email: uniqueEmail("uc27.mobile") })
    await page.goto("/profile")
    await expect(page.getByRole("heading", { name: /Account & preferences/i })).toBeVisible()
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    expect(overflow).toBe(false)
  })
})

test.describe("UC 2.8 — Update Profile Information", () => {
  test("[E2E-UC2.8-01] Update Full Name and Bio and persist across page reload", async ({
    page,
  }) => {
    await registerViaUi(page, {
      fullName: "Original Traveler",
      email: uniqueEmail("uc28.update"),
    })
    await page.goto("/profile")
    await page.getByRole("button", { name: /Edit Profile/i }).click()
    await page.locator('input[name="name"]').fill("Updated Traveler")
    await page.locator('textarea[name="bio"]').fill("Coffee hunter in Da Lat")
    await page.getByRole("button", { name: /Save profile/i }).click()

    await expect(page.getByRole("heading", { name: "Updated Traveler" })).toBeVisible()
    await expect(page.getByText("Coffee hunter in Da Lat")).toBeVisible()

    await page.reload()
    await expect(page.getByRole("heading", { name: "Updated Traveler" })).toBeVisible()
    await expect(page.getByText("Coffee hunter in Da Lat")).toBeVisible()
  })

  test("[E2E-UC2.8-02] Save travel & notification preferences and persist across reload", async ({
    page,
  }) => {
    await registerViaUi(page, { email: uniqueEmail("uc28.prefs") })
    await page.goto("/profile")
    await page.getByLabel("Home currency").selectOption("USD")
    await page.getByLabel("Timezone").selectOption("Asia/Tokyo")
    await page.getByRole("switch", { name: /Email inspiration/i }).click()
    await page.getByRole("button", { name: /Save Preferences/i }).click()
    await expect(page.getByText(/Preferences saved to your account/i)).toBeVisible()

    await page.reload()
    await expect(page.getByLabel("Home currency")).toHaveValue("USD")
    await expect(page.getByLabel("Timezone")).toHaveValue("Asia/Tokyo")
  })

  test("[E2E-UC2.8-03] Cancel Edit Profile discards unsaved changes", async ({
    page,
  }) => {
    await registerViaUi(page, {
      fullName: "Keep Name",
      email: uniqueEmail("uc28.cancel"),
    })
    await page.goto("/profile")
    await page.getByRole("button", { name: /Edit Profile/i }).click()
    await page.locator('input[name="name"]').fill("Discarded Name")
    await page.getByRole("button", { name: /^Cancel$/i }).click()
    await expect(page.getByRole("heading", { name: "Keep Name" })).toBeVisible()
  })

  test("[E2E-UC2.8-04] Change password from Profile and sign in with updated password", async ({
    page,
  }) => {
    const { email, password } = await registerViaUi(page, {
      email: uniqueEmail("uc28.chpw"),
    })
    await page.goto("/profile")
    await page.getByRole("button", { name: /^Password$/i }).click()
    await page.locator('input[name="current"]').fill(password)
    await page.locator('input[name="new"]').fill("ChangedPass99!")
    await page.locator('input[name="confirm"]').fill("ChangedPass99!")
    await page.getByRole("button", { name: /Update password/i }).click()
    await expect(page.getByText(/Password updated successfully/i)).toBeVisible()

    // Sign out and log in with new password
    await page.getByRole("button", { name: /Open account menu/i }).click()
    await page.getByRole("button", { name: /^Sign Out$/i }).click()
    await page.getByRole("button", { name: /Sign Out Now/i }).click()

    await page.getByPlaceholder("you@example.com").fill(email)
    await page.getByPlaceholder("Enter your password").fill("ChangedPass99!")
    await page.getByRole("button", { name: /Sign in to workspace/i }).click()
    await expect(page).toHaveURL(/\/dashboard/)
  })

  test("[E2E-UC2.8-05] Reject incorrect current password in Change Password modal", async ({
    page,
  }) => {
    await registerViaUi(page, { email: uniqueEmail("uc28.badpw") })
    await page.goto("/profile")
    await page.getByRole("button", { name: /^Password$/i }).click()
    await page.locator('input[name="current"]').fill("NotMyPassword!")
    await page.locator('input[name="new"]').fill("NewValidPass1!")
    await page.locator('input[name="confirm"]').fill("NewValidPass1!")
    await page.getByRole("button", { name: /Update password/i }).click()
    await expect(page.getByRole("alert")).toContainText(/Current password is incorrect/i)
  })
})

test.describe("UC 2.21 — Log Out", () => {
  test("[E2E-UC2.21-01] Sign out current device via avatar menu and confirmation modal", async ({
    page,
  }) => {
    await registerViaUi(page, { email: uniqueEmail("uc221.single") })
    await page.getByRole("button", { name: /Open account menu/i }).click()
    await page.getByRole("button", { name: /^Sign Out$/i }).click()
    await page.getByRole("button", { name: /Sign Out Now/i }).click()
    await expect(page).toHaveURL(/\/login/)
  })

  test("[E2E-UC2.21-02] Cancel logout via Stay signed in preserves session", async ({
    page,
  }) => {
    await registerViaUi(page, { email: uniqueEmail("uc221.cancel") })
    await page.getByRole("button", { name: /Open account menu/i }).click()
    await page.getByRole("button", { name: /^Sign Out$/i }).click()
    await page.getByRole("button", { name: /Stay signed in/i }).click()
    await expect(page).toHaveURL(/\/dashboard/)
  })

  test("[E2E-UC2.21-03] Block protected routes and APIs immediately after logout", async ({
    page,
  }) => {
    await registerViaUi(page, { email: uniqueEmail("uc221.block") })
    await page.getByRole("button", { name: /Open account menu/i }).click()
    await page.getByRole("button", { name: /^Sign Out$/i }).click()
    await page.getByRole("button", { name: /Sign Out Now/i }).click()
    await expect(page).toHaveURL(/\/login/)

    const tripsStatus = await page.evaluate(async () => {
      const res = await fetch("/api/v1/trips", { credentials: "include" })
      return res.status
    })
    expect(tripsStatus).toBe(401)
    await page.goto("/dashboard")
    await expect(page).toHaveURL(/\/login/)
  })

  test("[E2E-UC2.21-04] Sign out All active devices revokes separate peer browser session", async ({
    browser,
  }) => {
    const ctxA = await browser.newContext()
    const ctxB = await browser.newContext()
    const pageA = await ctxA.newPage()
    const pageB = await ctxB.newPage()

    const { email, password } = await registerViaUi(pageA, {
      email: uniqueEmail("uc221.all"),
    })

    await pageB.goto("/login")
    await pageB.getByPlaceholder("you@example.com").fill(email)
    await pageB.getByPlaceholder("Enter your password").fill(password)
    await pageB.getByRole("button", { name: /Sign in to workspace/i }).click()
    await expect(pageB).toHaveURL(/\/dashboard/)

    // Sign out ALL devices from Browser A
    await pageA.getByRole("button", { name: /Open account menu/i }).click()
    await pageA.getByRole("button", { name: /^Sign Out$/i }).click()
    await pageA.getByLabel(/All active devices/i).check()
    await pageA.getByRole("button", { name: /Sign Out Now/i }).click()
    await expect(pageA).toHaveURL(/\/login/)

    // Browser B must receive 401 and redirect to /login
    const peerMeStatus = await pageB.evaluate(async () => {
      const res = await fetch("/api/v1/auth/me", { credentials: "include" })
      return res.status
    })
    expect(peerMeStatus).toBe(401)
    await pageB.reload()
    await expect(pageB).toHaveURL(/\/login/)

    await ctxA.close()
    await ctxB.close()
  })

  test("[E2E-UC2.21-05] Sign out end-to-end on mobile viewport (390x844)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await registerViaUi(page, { email: uniqueEmail("uc221.mob") })
    await page.getByRole("button", { name: /Open account menu/i }).click()
    await page.getByRole("button", { name: /^Sign Out$/i }).click()
    await page.getByRole("button", { name: /Sign Out Now/i }).click()
    await expect(page).toHaveURL(/\/login/)
  })
})

test.describe("UC 2.22 — Delete Account", () => {
  test("[E2E-UC2.22-01] Permanently delete account with password and DELETE confirmation", async ({
    page,
  }) => {
    const { email, password } = await registerViaUi(page, {
      email: uniqueEmail("uc222.del"),
    })
    await page.goto("/profile")
    await page.getByRole("button", { name: /Delete account/i }).click()

    await page.locator('input[type="password"]').fill(password)
    await page.getByPlaceholder("DELETE").fill("DELETE")
    await page.getByRole("checkbox").check()
    await page.getByRole("button", { name: /Delete Account Permanently/i }).click()

    await expect(page).toHaveURL(/\/login\?deleted=1/)
    await expect(page.getByText(/permanently deleted/i)).toBeVisible()

    // Subsequent login must fail with 401
    await page.getByPlaceholder("you@example.com").fill(email)
    await page.getByPlaceholder("Enter your password").fill(password)
    await page.getByRole("button", { name: /Sign in to workspace/i }).click()
    await expect(page.getByRole("alert")).toContainText(/Invalid email or password/i)
  })

  test("[E2E-UC2.22-02] Keep Delete submit disabled when phrase is lowercase or checkbox unchecked", async ({
    page,
  }) => {
    const { password } = await registerViaUi(page, {
      email: uniqueEmail("uc222.phrase"),
    })
    await page.goto("/profile")
    await page.getByRole("button", { name: /Delete account/i }).click()

    const submit = page.getByRole("button", { name: /Delete Account Permanently/i })
    await page.locator('input[type="password"]').fill(password)
    await page.getByPlaceholder("DELETE").fill("delete")
    await page.getByRole("checkbox").check()
    await expect(submit).toBeDisabled()

    await page.getByPlaceholder("DELETE").fill("DELETE")
    await page.getByRole("checkbox").uncheck()
    await expect(submit).toBeDisabled()
  })

  test("[E2E-UC2.22-03] Reject incorrect password on Delete Account and preserve account", async ({
    page,
  }) => {
    await registerViaUi(page, { email: uniqueEmail("uc222.badpw") })
    await page.goto("/profile")
    await page.getByRole("button", { name: /Delete account/i }).click()

    await page.locator('input[type="password"]').fill("WrongPassword!")
    await page.getByPlaceholder("DELETE").fill("DELETE")
    await page.getByRole("checkbox").check()
    await page.getByRole("button", { name: /Delete Account Permanently/i }).click()

    await expect(page.getByRole("alert")).toContainText(/Incorrect password/i)
    await page.goto("/profile")
    await expect(page.getByRole("heading", { name: /Account & preferences/i })).toBeVisible()
  })

  test("[E2E-UC2.22-04] Cancel Delete Account via Keep my account returns to Profile", async ({
    page,
  }) => {
    await registerViaUi(page, { email: uniqueEmail("uc222.cancel") })
    await page.goto("/profile")
    await page.getByRole("button", { name: /Delete account/i }).click()
    await page.getByRole("button", { name: /Keep my account/i }).click()
    await expect(page.getByRole("heading", { name: /Account & preferences/i })).toBeVisible()
  })

  test("[E2E-UC2.22-05] Delete account cleanly when user owns a solo trip", async ({
    page,
  }) => {
    const { password } = await registerViaUi(page, {
      email: uniqueEmail("uc222.solo"),
    })
    // Create a solo trip via API in authenticated context
    const createdStatus = await page.evaluate(async () => {
      const res = await fetch("/api/v1/trips", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Solo Trip To Remove",
          destination: "Đà Lạt",
          start_date: "2027-03-01",
          end_date: "2027-03-02",
          total_budget: 1000000,
          base_currency: "VND",
        }),
      })
      return res.status
    })
    expect(createdStatus).toBe(201)

    await page.goto("/profile")
    await page.getByRole("button", { name: /Delete account/i }).click()
    await expect(page.getByText(/Leadership safeguard satisfied/i)).toBeVisible()
    await page.locator('input[type="password"]').fill(password)
    await page.getByPlaceholder("DELETE").fill("DELETE")
    await page.getByRole("checkbox").check()
    await page.getByRole("button", { name: /Delete Account Permanently/i }).click()
    await expect(page).toHaveURL(/\/login\?deleted=1/)
  })
})
