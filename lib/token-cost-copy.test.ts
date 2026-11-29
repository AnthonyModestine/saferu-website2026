import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { TOKEN_ESTIMATES } from "./openai-usage"
import {
  EVENT_CANCELLATION_TOKEN_ESTIMATE,
  aiTokenUseCopy,
  aiTokenUseShort,
  cancellationConfirmCopy,
} from "./token-cost-copy"

describe("token-accurate cost copy (O-4)", () => {
  it("never mentions credits or a fixed '1 credit' price", () => {
    const texts = [
      aiTokenUseCopy(4000),
      aiTokenUseShort(4000),
      cancellationConfirmCopy({ channel: "X", kind: "cancellation", replacesSaved: false }),
      cancellationConfirmCopy({ channel: "Facebook", kind: "reschedule", replacesSaved: true }),
    ]
    for (const t of texts) {
      assert.doesNotMatch(t, /\bcredits?\b/i)
      assert.match(t, /tokens/i)
    }
  })

  it("is derived from the real reservation estimate, so it cannot drift from billing", () => {
    assert.equal(EVENT_CANCELLATION_TOKEN_ESTIMATE, TOKEN_ESTIMATES.eventCancellation)
    const copy = cancellationConfirmCopy({ channel: "X", kind: "cancellation", replacesSaved: false })
    assert.ok(copy.includes(TOKEN_ESTIMATES.eventCancellation.toLocaleString("en-US")))
  })

  it("keeps the replace warning when a saved message exists", () => {
    const copy = cancellationConfirmCopy({ channel: "Facebook", kind: "reschedule", replacesSaved: true })
    assert.match(copy, /replaces the saved one/)
    assert.match(copy, /Facebook reschedule/)
  })
})
