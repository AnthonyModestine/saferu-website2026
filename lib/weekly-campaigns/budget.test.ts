import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { budgetBlocksGeneration } from "@/lib/weekly-campaigns/campaign-models"

describe("weekly campaign budget", () => {
  it("stops at the image cap and keeps the reason explicit", () => {
    const result = budgetBlocksGeneration({ imageCalls: 24, estimatedUsd: 1 })
    assert.equal(result.blocked, true)
    assert.match(result.reason || "", /image cap/i)
  })

  it("allows work under the cap and budget", () => {
    assert.equal(budgetBlocksGeneration({ imageCalls: 2, estimatedUsd: 1 }).blocked, false)
  })
})