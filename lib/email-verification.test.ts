import assert from "node:assert/strict"
import { describe, it, before, after } from "node:test"
import { mkdtempSync, rmSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

/**
 * File-store email verification token tests (no Neon, no Resend).
 */
describe("email verification tokens", () => {
  let prevCwd: string
  let dir: string

  before(() => {
    dir = mkdtempSync(path.join(tmpdir(), "saferu-email-verify-"))
    prevCwd = process.cwd()
    process.chdir(dir)
    delete process.env.POSTGRES_URL
    delete process.env.DATABASE_URL
    delete process.env.POSTGRES_URL_NON_POOLING
    delete process.env.NEON_DATABASE_URL
    delete process.env.SAFERU_DATABASE_URL
  })

  after(() => {
    process.chdir(prevCwd)
    rmSync(dir, { recursive: true, force: true })
  })

  it("creates single-use expiring tokens", async () => {
    const { createEmailVerificationToken, consumeEmailVerificationToken } = await import(
      "./email-verification-tokens"
    )
    const token = await createEmailVerificationToken("agency@example.com")
    assert.ok(token.length > 20)
    const email = await consumeEmailVerificationToken(token)
    assert.equal(email, "agency@example.com")
    const again = await consumeEmailVerificationToken(token)
    assert.equal(again, null)
  })

  it("replaces prior token for same email", async () => {
    const { createEmailVerificationToken, consumeEmailVerificationToken } = await import(
      "./email-verification-tokens"
    )
    const first = await createEmailVerificationToken("pio@example.com")
    const second = await createEmailVerificationToken("pio@example.com")
    assert.equal(await consumeEmailVerificationToken(first), null)
    assert.equal(await consumeEmailVerificationToken(second), "pio@example.com")
  })
})

describe("email unverified response", () => {
  it("returns stable code", async () => {
    const { EMAIL_UNVERIFIED_CODE, emailUnverifiedResponse } = await import("./email-verification")
    assert.equal(EMAIL_UNVERIFIED_CODE, "email_unverified")
    const res = emailUnverifiedResponse()
    assert.equal(res.status, 403)
    const body = await res.json()
    assert.equal(body.code, "email_unverified")
  })
})

describe("Stripe must not establish email ownership", () => {
  it("webhook route does not mark email verified", () => {
    const src = readFileSync(path.join(ROOT, "app/api/webhooks/stripe/route.ts"), "utf8")
    assert.doesNotMatch(src, /markMemberEmailVerified/)
    assert.match(src, /checkout\.session\.completed/)
    assert.match(src, /addTokenPack/)
    assert.match(src, /claimStripeEvent/)
  })

  it("isMemberEmailVerified source does not call Stripe paid helpers", () => {
    const src = readFileSync(path.join(ROOT, "lib/email-verification.ts"), "utf8")
    assert.doesNotMatch(src, /getIsPaidByEmail/)
    assert.doesNotMatch(src, /markMemberEmailVerified/)
    assert.doesNotMatch(src, /from ["']@\/lib\/stripe|stripe\.customers|subscriptions\.list/)
    assert.match(src, /emailVerifiedAt/)
  })

  it("checkout requires a signed-in member and does not send them to verify again", () => {
    const src = readFileSync(path.join(ROOT, "app/actions/stripe.ts"), "utf8")
    assert.match(src, /requireVerifiedCheckoutMember/)
    const helper = readFileSync(path.join(ROOT, "lib/stripe-checkout-member.ts"), "utf8")
    assert.match(helper, /Sign in required before checkout/)
    assert.doesNotMatch(helper, /isMemberEmailVerified/)
    assert.doesNotMatch(helper, /verify your email/i)
  })

  it("signup sends verification via Resend helper", () => {
    const src = readFileSync(path.join(ROOT, "app/api/members/signup/route.ts"), "utf8")
    assert.match(src, /createEmailVerificationToken/)
    assert.match(src, /sendEmailVerificationEmail/)
    assert.match(src, /getAppBaseUrl/)
  })

  it("resend and verify routes exist with rate limits", () => {
    const resend = readFileSync(path.join(ROOT, "app/api/members/resend-verification/route.ts"), "utf8")
    const verify = readFileSync(path.join(ROOT, "app/api/members/verify-email/route.ts"), "utf8")
    assert.match(resend, /checkAuthRateLimit/)
    assert.match(verify, /checkAuthRateLimit/)
    assert.match(verify, /consumeEmailVerificationToken/)
    assert.match(verify, /markMemberEmailVerified/)
    assert.match(verify, /createMemberSession/)
  })

  it("password reset remains separate from verification", () => {
    const forgot = readFileSync(path.join(ROOT, "app/api/members/forgot-password/route.ts"), "utf8")
    const reset = readFileSync(path.join(ROOT, "app/api/members/reset-password/route.ts"), "utf8")
    assert.match(forgot, /createResetToken/)
    assert.match(forgot, /sendPasswordResetEmail/)
    assert.match(reset, /consumeResetToken/)
    assert.doesNotMatch(forgot, /markMemberEmailVerified/)
  })

  it("admin can mark verified for support migration without touching credits", () => {
    const src = readFileSync(path.join(ROOT, "app/api/admin/members/verify-email/route.ts"), "utf8")
    assert.match(src, /getAdminSession/)
    assert.match(src, /markMemberEmailVerified/)
    assert.match(src, /recordAdminAudit/)
    assert.match(src, /ALLOWED_EVIDENCE|evidence/)
    assert.doesNotMatch(src, /addTokenPack/)
    assert.doesNotMatch(src, /purgeGenerations/)
    assert.doesNotMatch(src, /getIsPaidByEmail|stripe\.customers|checkout\.session/)
  })
})
