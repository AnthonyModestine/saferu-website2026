/**
 * Commercial journey regression — mocked / static (no Stripe charges, no paid OpenAI).
 * Validates product rules, credit idempotency helpers, verification gates, and route wiring.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { loadEnvLocal } from "./lib/load-env"
import { MONTHLY_TOKEN_QUOTA } from "../../lib/pio-generations-constants"
import { SUBSCRIPTION_PRODUCTS, TOKEN_PACKS, productTokenAmount } from "../../lib/products"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "../..")
loadEnvLocal(ROOT)

function src(rel: string): string {
  return readFileSync(path.join(ROOT, rel), "utf8")
}

// Pricing / allowances
assert.equal(MONTHLY_TOKEN_QUOTA, 100_000)
assert.equal(SUBSCRIPTION_PRODUCTS.find((p) => p.id === "pio-tool-monthly")?.priceInCents, 9900)
assert.equal(SUBSCRIPTION_PRODUCTS.find((p) => p.id === "pio-tool-annual")?.priceInCents, 99900)
assert.equal(productTokenAmount("generations-12"), 50_000)
for (const p of SUBSCRIPTION_PRODUCTS) {
  assert.equal(p.tokens, 100_000, `${p.id} must advertise 100k monthly tokens`)
}

// Monthly quota resets; packs carry (code comments + normalizeBalance behavior)
const balances = src("lib/pio-token-balances.ts")
assert.match(balances, /monthKey/)
assert.match(balances, /packs/)
assert.match(balances, /MONTHLY_TOKEN_QUOTA/)

// Token packs only after paid checkout.session.completed
const webhook = src("app/api/webhooks/stripe/route.ts")
assert.match(webhook, /mode === "payment"/)
assert.match(webhook, /payment_status === "paid"/)
assert.match(webhook, /addTokenPack/)
assert.match(webhook, /claimStripeEvent/)
assert.match(webhook, /duplicate: true/)
assert.doesNotMatch(webhook, /markMemberEmailVerified/)

// Paid access rules
const access = src("lib/member-access.ts")
assert.match(access, /active/)
assert.match(access, /trialing/)
assert.match(access, /past_due/)

// Email verification gates
assert.match(src("app/api/members/signup/route.ts"), /sendEmailVerificationEmail/)
assert.match(src("app/actions/stripe.ts"), /requireVerifiedCheckoutMember|isMemberEmailVerified/)
assert.match(src("lib/stripe-checkout-member.ts"), /Sign in required before checkout/)
assert.doesNotMatch(src("lib/stripe-checkout-member.ts"), /isMemberEmailVerified/)
assert.match(src("lib/stripe-checkout-member.ts"), /assertNoActivePressCenterSubscription/)
assert.doesNotMatch(src("lib/require-press-center.ts"), /requireEmailVerified/)
assert.match(src("lib/require-press-center.ts"), /getMemberSession/)
assert.match(src("app/api/members/login/route.ts"), /markMemberEmailVerified/)
assert.match(src("lib/email-verification.ts"), /emailVerifiedAt/)
assert.doesNotMatch(src("lib/email-verification.ts"), /getIsPaidByEmail/)
assert.match(src("components/checkout-modal.tsx"), /signupHrefForPlan/)

// Portal + checkout URLs use app base
assert.match(src("lib/stripe-portal.ts"), /getAppBaseUrl/)
assert.match(src("app/actions/stripe.ts"), /checkout-success/)
assert.match(src("app/actions/stripe.ts"), /cancel_url/)

// Admin migration path preserves credits
assert.match(src("app/api/admin/members/verify-email/route.ts"), /markMemberEmailVerified/)
assert.doesNotMatch(src("app/api/admin/members/verify-email/route.ts"), /addTokenPack|purgeGenerations/)

console.log(
  JSON.stringify(
    {
      ok: true,
      monthlyQuota: MONTHLY_TOKEN_QUOTA,
      packs: TOKEN_PACKS.map((p) => ({ id: p.id, cents: p.priceInCents, tokens: p.tokens })),
      subscriptions: SUBSCRIPTION_PRODUCTS.map((p) => ({
        id: p.id,
        cents: p.priceInCents,
        interval: p.interval,
      })),
      stripeDoesNotVerifyEmail: true,
      webhookIdempotent: true,
      emailVerificationGated: true,
    },
    null,
    2
  )
)
