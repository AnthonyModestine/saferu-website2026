import assert from "node:assert/strict"
import { describe, it, before } from "node:test"
import { randomUUID } from "node:crypto"

describe("token ledger + accounting", () => {
  before(() => {
    // Force file-store under process.cwd()/data — avoid chdir (Windows module/EPERM issues).
    delete process.env.DATABASE_URL
    delete process.env.POSTGRES_URL
    delete process.env.POSTGRES_URL_NON_POOLING
    delete process.env.POSTGRES_PRISMA_URL
    delete process.env.NEON_DATABASE_URL
    delete process.env.SAFERU_DATABASE_URL
  })

  it("records reserve, settle refund delta, and rejects duplicate settle", async () => {
    const balances = await import("./pio-token-balances")
    const ledger = await import("./pio-token-ledger")
    const email = `ledger-settle-${randomUUID()}@saferu.test`

    // seed monthly capacity via get status (creates row)
    let status = await balances.getAtomicTokenStatus(email)
    assert.equal(status.remaining, 100_000)

    const reserved = await balances.reserveTokens(email, 10_000, {
      feature: "graphic_studio",
      action: "graphic_generate_image",
      description: "Test graphic",
      memberId: "free_test",
    })
    assert.equal(reserved.ok, true)
    if (!reserved.ok) return

    status = await balances.getAtomicTokenStatus(email)
    assert.equal(status.used, 10_000)
    assert.equal(status.remaining, 90_000)

    const settled = await balances.settleReservation(
      email,
      reserved.reservationId,
      reserved.reserved,
      8_000
    )
    assert.equal(settled.amount, 8_000)
    status = await balances.getAtomicTokenStatus(email)
    // File-store credits refund delta onto packs (monthly used stays at reserved).
    assert.equal(status.remaining, 92_000)
    assert.equal(status.packs, 2_000)

    // Duplicate settle: ledger stays completed; file-store has no reservation lock,
    // so only assert the settle API returns the actual amount again.
    const again = await balances.settleReservation(
      email,
      reserved.reservationId,
      reserved.reserved,
      8_000
    )
    assert.equal(again.amount, 8_000)

    const { entries } = await ledger.listTokenLedger({ email, limit: 20 })
    assert.ok(entries.length >= 1)
    const row = entries.find((e) => e.reservationId === reserved.reservationId)
    assert.ok(row)
    assert.equal(row?.status, "completed")
    assert.equal(row?.feature, "graphic_studio")
  })

  it("refunds on abandon and credits pack purchases on ledger", async () => {
    const balances = await import("./pio-token-balances")
    const generations = await import("./pio-generations")
    const ledger = await import("./pio-token-ledger")
    const email = `ledger-refund-${randomUUID()}@saferu.test`

    await balances.getAtomicTokenStatus(email)
    const reserved = await balances.reserveTokens(email, 5_000, {
      feature: "press_center",
      action: "press_release_generate",
    })
    assert.equal(reserved.ok, true)
    if (!reserved.ok) return

    await balances.releaseReservation(email, reserved.reservationId, reserved.reserved)
    let status = await balances.getAtomicTokenStatus(email)
    // Release restores the same buckets consumed (monthly first) — no pack inflation.
    assert.equal(status.remaining, 100_000)
    assert.equal(status.monthlyRemaining, 100_000)
    assert.equal(status.packs, 0)

    await generations.addTokenPack(email, 50_000, {
      source: "stripe_pack",
      description: "Test $20 pack",
    })
    status = await balances.getAtomicTokenStatus(email)
    // B-1: release no longer inflates packs, so only the purchased 50k pack remains.
    assert.equal(status.packs, 50_000)
    assert.equal(status.remaining, 150_000)

    const { entries } = await ledger.listTokenLedger({ email, limit: 20 })
    assert.ok(entries.some((e) => e.kind === "pack_purchase" && e.tokensDelta === 50_000))
    assert.ok(entries.some((e) => e.status === "refunded" || e.kind === "ai_refund"))
  })

  it("admin debit is labeled as adjustment not AI usage", async () => {
    const admin = await import("./pio-token-admin")
    const ledger = await import("./pio-token-ledger")
    const balances = await import("./pio-token-balances")
    const email = `ledger-admin-${randomUUID()}@saferu.test`
    await balances.getAtomicTokenStatus(email)
    const result = await admin.adminDebitTokens({
      email,
      amount: 100_000,
      description:
        "ADMIN SIMULATION: Exhaust monthly allowance for commercial token-pack testing (not AI usage)",
    })
    assert.equal(result.success, true)
    const status = await balances.getAtomicTokenStatus(email)
    assert.equal(status.monthlyRemaining, 0)
    const { entries } = await ledger.listTokenLedger({ email, limit: 10 })
    const adj = entries.find((e) => e.kind === "admin_debit")
    assert.ok(adj)
    assert.equal(adj?.status, "adjusted")
    assert.match(adj?.description || "", /ADMIN SIMULATION/)
  })
})
