import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { sanitizeCampaignError } from "@/lib/weekly-campaigns/sanitize"

describe("sanitizeCampaignError", () => {
  it("redacts api keys and truncates long messages", () => {
    const cleaned = sanitizeCampaignError(
      "OpenAI failed sk-abc123XYZ_secret bearer token https://api.openai.com/v1/images?key=sk-leak " +
        "x".repeat(400)
    )
    assert.doesNotMatch(cleaned, /sk-abc123/)
    assert.match(cleaned, /\[redacted\]/)
    assert.ok(cleaned.length <= 280)
  })

  it("falls back for empty input", () => {
    assert.equal(sanitizeCampaignError(""), "Graphic generation failed")
  })
})
