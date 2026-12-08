import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  formatCampaignGraphicFailure,
  sanitizeCampaignError,
} from "@/lib/weekly-campaigns/sanitize"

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

  it("rewrites customer Graphic Studio logo billing copy", () => {
    const pio =
      "We couldn't place your agency logo on the graphic. You were not charged. Check your logo in Agency Settings, then try again."
    const cleaned = sanitizeCampaignError(pio)
    assert.doesNotMatch(cleaned, /agency settings/i)
    assert.doesNotMatch(cleaned, /not charged/i)
    assert.match(cleaned, /pastes the official logo/i)
  })

  it("rewrites OpenAI agency-logo attach failures for admin", () => {
    const cleaned = formatCampaignGraphicFailure(
      "openai_error",
      "OpenAI could not generate the graphic with your agency logo."
    )
    assert.doesNotMatch(cleaned, /agency logo/i)
    assert.match(cleaned, /pastes the official logo/i)
  })
})