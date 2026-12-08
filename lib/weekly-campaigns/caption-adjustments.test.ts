import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { CAPTION_ADJUSTMENTS, captionAdjustment } from "@/lib/weekly-campaigns/caption-adjustments"

describe("campaign caption adjustments", () => {
  it("offers three plain choices", () => {
    assert.deepEqual(
      CAPTION_ADJUSTMENTS.map((item) => item.label),
      ["Say more", "Say less", "More like us"]
    )
  })

  it("rewrites the social caption only", () => {
    for (const item of CAPTION_ADJUSTMENTS) {
      assert.equal(captionAdjustment(item.id)?.id, item.id)
      assert.match(item.instructions, /social message/i)
      assert.match(item.instructions, /goal of this article/i)
      assert.match(item.instructions, /do not change the headline/i)
      assert.match(item.instructions, /#SaferU/)
      assert.match(item.instructions, /#SaferNeighborhoodsTogether/)
    }
    assert.equal(captionAdjustment("louder"), null)
  })
})
