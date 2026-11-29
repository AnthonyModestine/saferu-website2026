import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { evaluateTokenPackEligibility } from "./token-pack-eligibility"

describe("token pack purchase eligibility", () => {
  it("rejects non-subscribers", () => {
    const r = evaluateTokenPackEligibility({
      isPaidSubscriber: false,
      remaining: 0,
    })
    assert.equal(r.ok, false)
    assert.match(r.reason, /subscriber/i)
  })

  it("allows paid subscribers when remaining is zero", () => {
    const r = evaluateTokenPackEligibility({
      isPaidSubscriber: true,
      remaining: 0,
    })
    assert.equal(r.ok, true)
    if (r.ok) assert.equal(r.reason, "exhausted")
  })

  it("allows paid subscribers when remaining is below required for the action", () => {
    const r = evaluateTokenPackEligibility({
      isPaidSubscriber: true,
      remaining: 3_000,
      requiredTokens: 10_000,
    })
    assert.equal(r.ok, true)
    if (r.ok) assert.equal(r.reason, "insufficient_for_action")
  })

  it("rejects when remaining covers the requested action", () => {
    const r = evaluateTokenPackEligibility({
      isPaidSubscriber: true,
      remaining: 50_000,
      requiredTokens: 10_000,
    })
    assert.equal(r.ok, false)
    assert.match(r.reason, /enough/i)
  })

  it("rejects positive remaining without a requiredTokens shortfall proof", () => {
    const r = evaluateTokenPackEligibility({
      isPaidSubscriber: true,
      remaining: 5_000,
      requiredTokens: null,
    })
    assert.equal(r.ok, false)
  })

  it("preserves fractional/float inputs by flooring", () => {
    const r = evaluateTokenPackEligibility({
      isPaidSubscriber: true,
      remaining: 999.9,
      requiredTokens: 1000.1,
    })
    assert.equal(r.ok, true)
  })
})
