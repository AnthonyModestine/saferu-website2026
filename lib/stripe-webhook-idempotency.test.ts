import assert from "node:assert/strict"
import { describe, it, before, after } from "node:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

describe("stripe webhook idempotency (file store)", () => {
  let prevCwd: string
  let dir: string

  before(() => {
    dir = mkdtempSync(path.join(tmpdir(), "saferu-stripe-idem-"))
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

  it("claims once and rejects duplicates", async () => {
    // Dynamic import after chdir; module resolves data path at call time via cwd for file store.
    const mod = await import("./stripe-webhook-idempotency")
    const id = `evt_test_${Date.now()}`
    assert.equal(await mod.claimStripeEvent(id, "checkout.session.completed"), true)
    assert.equal(await mod.claimStripeEvent(id, "checkout.session.completed"), false)
    await mod.releaseStripeEventClaim(id)
    assert.equal(await mod.claimStripeEvent(id, "checkout.session.completed"), true)
  })
})
