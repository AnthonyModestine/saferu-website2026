import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { choosableShortfall } from "@/lib/weekly-campaigns/campaign-choices"

describe("weekly campaign choices", () => {
  it("asks for enough new articles to leave three choices", () => {
    assert.equal(choosableShortfall(["ready", "ready", "ready"]), 0)
    assert.equal(choosableShortfall(["ready", "rejected", "pending_graphics"]), 1)
    assert.equal(choosableShortfall(["saved", "approved"]), 3)
    assert.equal(choosableShortfall([]), 3)
  })
})
