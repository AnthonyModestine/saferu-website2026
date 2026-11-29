import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  buildPackBroadcast,
  formatTokenCount,
  normalizePurchase,
  parsePackBroadcast,
  purchaseDetail,
  purchaseHeadline,
} from "./token-pack-confirmation"

describe("token pack confirmation copy", () => {
  it("states the number of tokens purchased", () => {
    assert.equal(purchaseHeadline({ tokens: 50000, remaining: null }), "50,000 AI tokens added")
    assert.equal(purchaseHeadline({ tokens: 125000, remaining: 130000 }), "125,000 AI tokens added")
  })

  it("falls back to a clear generic headline when the amount is unknown", () => {
    assert.equal(purchaseHeadline({ tokens: null, remaining: null }), "Your AI tokens were added")
  })

  it("tells the customer they can continue and includes the balance when known", () => {
    const withBalance = purchaseDetail({ tokens: 25000, remaining: 31668 })
    assert.match(withBalance, /31,668 AI tokens/)
    assert.match(withBalance, /continue where you left off/i)
    const without = purchaseDetail({ tokens: 25000, remaining: null })
    assert.doesNotMatch(without, /balance is now/)
    assert.match(without, /continue where you left off/i)
  })

  it("formats counts with separators and never goes negative", () => {
    assert.equal(formatTokenCount(1234567), "1,234,567")
    assert.equal(formatTokenCount(-5), "0")
  })
})

describe("pack broadcast", () => {
  it("round-trips tokens and balance", () => {
    const msg = buildPackBroadcast({ tokens: 50000, remaining: 80000 }, 123)
    assert.equal(msg.type, "token-pack-updated")
    assert.equal(msg.at, 123)
    assert.deepEqual(parsePackBroadcast(msg), { tokens: 50000, remaining: 80000 })
  })

  it("still accepts legacy messages without a token count", () => {
    assert.deepEqual(parsePackBroadcast({ type: "token-pack-updated", at: 1 }), {
      tokens: null,
      remaining: null,
    })
  })

  it("rejects foreign or malformed payloads", () => {
    assert.equal(parsePackBroadcast(null), null)
    assert.equal(parsePackBroadcast("token-pack-updated"), null)
    assert.equal(parsePackBroadcast({ type: "other" }), null)
  })

  it("normalizes untrusted numbers", () => {
    assert.deepEqual(normalizePurchase({ tokens: -1, remaining: Number.NaN }), {
      tokens: null,
      remaining: null,
    })
    assert.deepEqual(normalizePurchase({ tokens: 25000.9, remaining: 0 }), {
      tokens: 25000,
      remaining: 0,
    })
    assert.deepEqual(normalizePurchase({ tokens: "25000", remaining: "5" }), {
      tokens: null,
      remaining: null,
    })
  })
})
