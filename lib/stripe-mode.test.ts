import assert from "node:assert/strict"
import { describe, it, beforeEach, afterEach } from "node:test"

describe("stripe mode detection", () => {
  const keys = ["STRIPE_SECRET_KEY", "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "STRIPE_WEBHOOK_SECRET"]
  const saved: Record<string, string | undefined> = {}

  beforeEach(() => {
    for (const k of keys) {
      saved[k] = process.env[k]
      delete process.env[k]
    }
  })

  afterEach(() => {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k]
      else process.env[k] = saved[k]
    }
  })

  it("detects live and test without exposing secrets", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_live_example_not_real"
    process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = "pk_live_example_not_real"
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_example"
    const { getStripeModeSummary } = await import("./stripe-mode")
    const summary = getStripeModeSummary()
    assert.equal(summary.secret, "live")
    assert.equal(summary.publishable, "live")
    assert.equal(summary.webhookSecretConfigured, true)
    assert.equal(summary.consistent, true)
  })

  it("flags test mode", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_example_not_real"
    process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = "pk_test_example_not_real"
    const { getStripeModeSummary } = await import("./stripe-mode")
    const summary = getStripeModeSummary()
    assert.equal(summary.secret, "test")
    assert.equal(summary.publishable, "test")
  })
})

describe("product pricing alignment", () => {
  it("matches UI subscription and pack amounts", async () => {
    const { SUBSCRIPTION_PRODUCTS, TOKEN_PACKS, productTokenAmount } = await import("./products")
    const monthly = SUBSCRIPTION_PRODUCTS.find((p) => p.id === "pio-tool-monthly")
    const annual = SUBSCRIPTION_PRODUCTS.find((p) => p.id === "pio-tool-annual")
    assert.equal(monthly?.priceInCents, 9900)
    assert.equal(annual?.priceInCents, 99900)
    assert.equal(monthly?.tokens, 100_000)
    assert.equal(annual?.tokens, 100_000)
    assert.equal(productTokenAmount("generations-5"), 25_000)
    assert.equal(productTokenAmount("generations-12"), 50_000)
    assert.equal(productTokenAmount("generations-35"), 125_000)
    assert.equal(TOKEN_PACKS.find((p) => p.id === "generations-5")?.priceInCents, 2500)
    assert.equal(TOKEN_PACKS.find((p) => p.id === "generations-12")?.priceInCents, 5000)
    assert.equal(TOKEN_PACKS.find((p) => p.id === "generations-35")?.priceInCents, 12500)
  })
})
