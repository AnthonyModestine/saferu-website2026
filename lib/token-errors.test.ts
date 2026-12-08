import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { OUT_OF_TOKENS_MESSAGE } from "./pio-generations-constants"
import {
  buildInsufficientTokensMessage,
  buildTokenErrorPayload,
  formatMonthlyResetLabel,
  isOutOfTokensError,
  nextMonthlyResetDate,
  parseTokenError,
} from "./token-errors"

describe("token error payloads", () => {
  it("builds OUT_OF_TOKENS when remaining is zero", () => {
    const p = buildTokenErrorPayload(0, 4000)
    assert.equal(p.code, "OUT_OF_TOKENS")
    assert.equal(p.error, OUT_OF_TOKENS_MESSAGE)
    assert.equal(p.remaining, 0)
    assert.equal(p.required, 4000)
  })

  it("builds INSUFFICIENT_TOKENS without exposing exact hold numbers", () => {
    const p = buildTokenErrorPayload(1200, 4000)
    assert.equal(p.code, "INSUFFICIENT_TOKENS")
    assert.equal(p.remaining, 1200)
    assert.equal(p.required, 4000)
    assert.equal(p.error, buildInsufficientTokensMessage(1200, 4000))
    assert.doesNotMatch(p.error, /1,200|4,000|needs about/i)
    assert.match(p.error, /not have enough AI tokens/i)
  })
})

describe("parseTokenError", () => {
  it("prefers structured code", () => {
    const out = parseTokenError(403, { error: "x", code: "OUT_OF_TOKENS" })
    assert.equal(out?.kind, "out")
    assert.equal(out?.remaining, 0)
    const ins = parseTokenError(403, {
      error: "x",
      code: "INSUFFICIENT_TOKENS",
      remaining: 10,
      required: 50,
    })
    assert.equal(ins?.kind, "insufficient")
    assert.equal(ins?.remaining, 10)
    assert.equal(ins?.required, 50)
  })

  it("falls back to the legacy message when no code is present", () => {
    const out = parseTokenError(403, { error: OUT_OF_TOKENS_MESSAGE })
    assert.equal(out?.kind, "out")
    const ins = parseTokenError(403, { error: buildInsufficientTokensMessage(5, 20) })
    assert.equal(ins?.kind, "insufficient")
  })

  it("ignores non-token errors and non-403 statuses", () => {
    assert.equal(parseTokenError(403, { error: "Subscription required" }), null)
    assert.equal(parseTokenError(429, { code: "OUT_OF_TOKENS", error: OUT_OF_TOKENS_MESSAGE }), null)
    assert.equal(parseTokenError(500, { error: "boom" }), null)
    assert.equal(parseTokenError(403, null), null)
    assert.equal(parseTokenError(403, "nope"), null)
  })

  it("isOutOfTokensError matches the canonical message", () => {
    assert.equal(isOutOfTokensError(OUT_OF_TOKENS_MESSAGE), true)
    assert.equal(isOutOfTokensError("Unauthorized"), false)
    assert.equal(isOutOfTokensError(undefined), false)
  })
})

describe("monthly reset", () => {
  it("resets on the first day of next calendar month (UTC)", () => {
    const d = nextMonthlyResetDate(new Date(Date.UTC(2026, 10, 28, 12)))
    assert.equal(d.toISOString().slice(0, 10), "2026-12-01")
    const dec = nextMonthlyResetDate(new Date(Date.UTC(2026, 11, 31, 23)))
    assert.equal(dec.toISOString().slice(0, 10), "2027-01-01")
    assert.equal(formatMonthlyResetLabel(new Date(Date.UTC(2026, 10, 28))), "December 1, 2026")
  })
})
