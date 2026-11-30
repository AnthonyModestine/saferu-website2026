import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { campaignPublishGateError } from "@/lib/weekly-campaigns/publish-gate"
import type { WeeklyCampaign, WeeklyCampaignPost } from "@/lib/weekly-campaigns/types"

function post(partial: Partial<WeeklyCampaignPost>): WeeklyCampaignPost {
  return {
    id: partial.id || "post_1",
    topic: "Topic",
    headline: "Short Headline",
    message: "Keep candles away from trees.",
    messageFormat: "paragraph",
    visualConcept: "Tree with safe lights",
    importantVisualDetails: [],
    caption: "Caption here",
    imageUrl: partial.imageUrl ?? null,
    status: partial.status || "planned",
    ...partial,
  }
}

function campaign(posts: WeeklyCampaignPost[]): WeeklyCampaign {
  return {
    id: "camp_1",
    title: "Holiday Fire Safety",
    summary: "Seasonal tips",
    theme: "holiday",
    whyThisWeek: "Christmas week",
    posts,
    status: "ready",
  }
}

describe("publish branding gate", () => {
  it("allows legacy ready posts without logoComposited flag", () => {
    const err = campaignPublishGateError(
      campaign([
        post({ status: "ready", imageUrl: "https://cdn.example/a.png" }),
        post({ id: "post_2", status: "ready", imageUrl: "https://cdn.example/b.png" }),
      ])
    )
    assert.equal(err, null)
  })

  it("blocks new-path posts missing programmatic logo", () => {
    const err = campaignPublishGateError(
      campaign([
        post({
          status: "ready",
          imageUrl: "https://cdn.example/a.png",
          unbrandedImageUrl: "https://cdn.example/a-base.png",
          logoComposited: false,
        }),
      ])
    )
    assert.match(err || "", /logo branding is missing/i)
  })

  it("allows new-path posts with logoComposited true", () => {
    const err = campaignPublishGateError(
      campaign([
        post({
          status: "ready",
          imageUrl: "https://cdn.example/a.png",
          unbrandedImageUrl: "https://cdn.example/a-base.png",
          logoComposited: true,
          logoPlacement: "bottom-left",
        }),
      ])
    )
    assert.equal(err, null)
  })

  it("blocks stale graphics after copy edits", () => {
    const err = campaignPublishGateError(
      campaign([
        post({
          status: "ready",
          imageUrl: "https://cdn.example/a.png",
          logoComposited: true,
          graphicStale: true,
        }),
      ])
    )
    assert.match(err || "", /pending copy\/visual edits/i)
  })

  it("blocks mixed campaigns when any post is new-path and another lacks logoComposited", () => {
    const err = campaignPublishGateError(
      campaign([
        post({
          status: "ready",
          imageUrl: "https://cdn.example/new.png",
          unbrandedImageUrl: "https://cdn.example/new-base.png",
          logoComposited: true,
        }),
        post({
          id: "post_2",
          status: "ready",
          imageUrl: "https://cdn.example/legacy.png",
        }),
      ])
    )
    assert.match(err || "", /logo branding is missing/i)
  })

  it("requires at least one post", () => {
    const err = campaignPublishGateError(campaign([]))
    assert.match(err || "", /at least one post/i)
  })
})
