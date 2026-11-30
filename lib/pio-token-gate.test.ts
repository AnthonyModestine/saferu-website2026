import assert from "node:assert/strict"
import { describe, it, before } from "node:test"
import { randomUUID } from "node:crypto"

describe("token gate shortfall responses", () => {
  before(() => {
    // Force the file store — never touch a real database.
    delete process.env.DATABASE_URL
    delete process.env.POSTGRES_URL
    delete process.env.POSTGRES_URL_NON_POOLING
    delete process.env.POSTGRES_PRISMA_URL
    delete process.env.NEON_DATABASE_URL
    delete process.env.SAFERU_DATABASE_URL
  })

  it("returns INSUFFICIENT_TOKENS (403) when 0 < remaining < estimate", async () => {
    const { reserveAiTokens } = await import("./pio-token-gate")
    const email = `gate-insufficient-${randomUUID()}@saferu.test`
    const result = await reserveAiTokens(email, 150_000)
    assert.equal(result.ok, false)
    if (result.ok) return
    assert.equal(result.response.status, 403)
    const body = await result.response.json()
    assert.equal(body.code, "INSUFFICIENT_TOKENS")
    assert.equal(body.remaining, 100_000)
    assert.equal(body.required, 150_000)
    assert.match(body.error, /token/i)
  })

  it("returns OUT_OF_TOKENS with the canonical message when remaining is 0", async () => {
    const { reserveAiTokens } = await import("./pio-token-gate")
    const { OUT_OF_TOKENS_MESSAGE } = await import("./pio-generations-constants")
    const balances = await import("./pio-token-balances")
    const email = `gate-out-${randomUUID()}@saferu.test`
    const drain = await balances.atomicConsumeTokens(email, 100_000)
    assert.equal(drain, true)

    const result = await reserveAiTokens(email, 4_000)
    assert.equal(result.ok, false)
    if (result.ok) return
    assert.equal(result.response.status, 403)
    const body = await result.response.json()
    assert.equal(body.code, "OUT_OF_TOKENS")
    assert.equal(body.error, OUT_OF_TOKENS_MESSAGE)
    assert.equal(body.remaining, 0)
    assert.equal(body.required, 4_000)
  })
})
