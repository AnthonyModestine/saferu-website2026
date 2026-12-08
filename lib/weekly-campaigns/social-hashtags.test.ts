import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  CAMPAIGN_REQUIRED_HASHTAGS,
  ensureCampaignCaptionHashtags,
} from "@/lib/weekly-campaigns/social-hashtags"

describe("ensureCampaignCaptionHashtags", () => {
  it("appends both required hashtags", () => {
    const out = ensureCampaignCaptionHashtags(
      "Bring packages inside as soon as they arrive."
    )
    assert.match(out, /Bring packages inside/)
    for (const tag of CAMPAIGN_REQUIRED_HASHTAGS) {
      assert.ok(out.includes(tag), `missing ${tag}`)
    }
    assert.ok(out.endsWith(CAMPAIGN_REQUIRED_HASHTAGS.join(" ")))
  })

  it("is idempotent when hashtags already present", () => {
    const once = ensureCampaignCaptionHashtags(
      "Lock your car. #SaferU #SaferNeighborhoodsTogether"
    )
    const twice = ensureCampaignCaptionHashtags(once)
    assert.equal(once, twice)
    assert.equal(
      (twice.match(/#SaferU\b/g) || []).length,
      1
    )
    assert.equal(
      (twice.match(/#SaferNeighborhoodsTogether\b/g) || []).length,
      1
    )
  })

  it("normalizes casing and strips extra hashtags", () => {
    const out = ensureCampaignCaptionHashtags(
      "Stay alert. #saferu #randomtag #SaferNeighborhoodsTogether"
    )
    assert.match(out, /^Stay alert\./)
    assert.ok(!out.toLowerCase().includes("#randomtag"))
    assert.ok(out.endsWith("#SaferU #SaferNeighborhoodsTogether"))
  })
})
