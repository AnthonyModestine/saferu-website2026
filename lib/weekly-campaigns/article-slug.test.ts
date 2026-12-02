import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  nextSimpleCampaignArticleSlug,
  simpleCampaignArticleSlug,
} from "@/lib/weekly-campaigns/article-slug"

describe("weekly campaign article URLs", () => {
  it("uses the title as a short readable path", () => {
    assert.equal(
      simpleCampaignArticleSlug("Holiday Cooking Fire Safety"),
      "holiday-cooking-fire-safety"
    )
  })

  it("drops the art prefix, punctuation, and a timestamp", () => {
    assert.equal(
      simpleCampaignArticleSlug("Stay Safe: New Year's Eve!"),
      "stay-safe-new-years-eve"
    )
  })

  it("cuts a long title on a word instead of mid-word", () => {
    const slug = simpleCampaignArticleSlug(
      "How to Keep the Christmas Tree Three Feet from the Fireplace All Season Long"
    )
    assert.ok(slug.length <= 48)
    assert.doesNotMatch(slug, /-$/)
    assert.match(slug, /^how-to-keep-the-christmas-tree/)
  })

  it("adds a number only when that address is already used", () => {
    const taken = new Set(["holiday-cooking-fire-safety"])
    assert.equal(
      nextSimpleCampaignArticleSlug("Holiday Cooking Fire Safety", (id) => taken.has(id)),
      "holiday-cooking-fire-safety-2"
    )
  })
})
