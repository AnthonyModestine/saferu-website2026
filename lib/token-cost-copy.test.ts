import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  EVENT_CANCELLATION_TOKEN_ESTIMATE,
  aiTokenUseCopy,
  aiTokenUseShort,
  cancellationConfirmCopy,
  tokenBalanceHealthLabel,
} from "./token-cost-copy"

describe("token-accurate cost copy (O-4) — no exact holds", () => {
  it("never mentions credits or exact token hold numbers", () => {
    const texts = [
      aiTokenUseCopy(4000),
      aiTokenUseShort(4000),
      cancellationConfirmCopy({ channel: "X", kind: "cancellation", replacesSaved: false }),
      cancellationConfirmCopy({ channel: "Facebook", kind: "reschedule", replacesSaved: true }),
    ]
    for (const t of texts) {
      assert.doesNotMatch(t, /\bcredits?\b/i)
      assert.doesNotMatch(t, /\d{1,3}(?:,\d{3})+/)
      assert.match(t, /Uses AI/i)
    }
  })

  it("event cancellation is free (0 hold) and copy stays qualitative", () => {
    assert.equal(EVENT_CANCELLATION_TOKEN_ESTIMATE, 0)
    const copy = cancellationConfirmCopy({ channel: "X", kind: "cancellation", replacesSaved: false })
    assert.match(copy, /Uses AI/)
    assert.doesNotMatch(copy, /held|about \d/i)
  })

  it("keeps the replace warning when a saved message exists", () => {
    const copy = cancellationConfirmCopy({ channel: "Facebook", kind: "reschedule", replacesSaved: true })
    assert.match(copy, /replaces the saved one/)
    assert.match(copy, /Facebook reschedule/)
  })

  it("maps balance to plenty left / running low / out", () => {
    assert.equal(tokenBalanceHealthLabel(80_000, 100_000), "plenty left")
    assert.equal(tokenBalanceHealthLabel(10_000, 100_000), "running low")
    assert.equal(tokenBalanceHealthLabel(0, 100_000), "out")
  })
})
