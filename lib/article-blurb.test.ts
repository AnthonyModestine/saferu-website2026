import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { shortArticleBlurb } from "@/lib/article-blurb"

describe("What's New card blurb", () => {
  it("keeps the first sentence and drops the rest", () => {
    const blurb = shortArticleBlurb(
      "Help households reduce the risk of a Christmas tree fire when they choose, set up and care for a real tree. Share setup advice before trees go up, then follow with daily habits residents can start as soon as the tree is in its stand."
    )
    assert.match(blurb, /Christmas tree fire/)
    assert.doesNotMatch(blurb, /Share setup advice/)
    assert.ok(blurb.length <= 140)
  })

  it("drops the second Thanksgiving sentence that was getting cut off", () => {
    const blurb = shortArticleBlurb(
      "Help your community stay safe during the busy Thanksgiving week with practical tips for safer travel, food prep, and home safety. Thanksgiving is this Thursday. Many families will travel, cook, and host gatherings, increasing risks of accidents, fires, and foodborne illness."
    )
    assert.match(blurb, /Thanksgiving week/)
    assert.doesNotMatch(blurb, /this Thursday/)
    assert.ok(blurb.length <= 140)
  })

  it("leaves a short line alone", () => {
    assert.equal(
      shortArticleBlurb("How to avoid becoming a victim to phantom hacker scams"),
      "How to avoid becoming a victim to phantom hacker scams"
    )
  })
})
