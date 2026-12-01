import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  campaignDraftSchema,
  normalizeCampaignDraft,
  normalizeMessageFormat,
} from "@/lib/weekly-campaigns/draft-normalize"

function post(messageFormat: string, headline: string) {
  return {
    headline,
    message: `${headline}. Take one practical step.`,
    messageFormat,
    visualConcept: "A resident taking the safer action.",
    caption: "The department tells neighbors what to do and why it matters this week.",
  }
}

describe("campaign draft normalize", () => {
  it("maps writing styles onto graphic layouts", () => {
    assert.equal(normalizeMessageFormat("direct_instruction"), "callout")
    assert.equal(normalizeMessageFormat("question_then_action"), "paragraph")
    assert.equal(normalizeMessageFormat("short_lines"), "bullets")
    assert.equal(normalizeMessageFormat("scene_then_action"), "paragraph")
  })

  it("accepts a planner draft that used style names and plain-text lists", () => {
    const raw = {
      weekLabel: "December 1, 2026",
      campaigns: ["Porch packages", "Tree lights", "Winter driving"].map((title) => ({
        title,
        timingReason: "Agencies should share this during the first week of December.",
        agencyAudience: "police",
        publicationStart: "2026-12-01",
        publicationEnd: "2026-12-07",
        creativeBrief: {
          motifs: "porch, packages",
          include: "a resident bringing a box inside",
          avoid: "brand logos",
        },
        posts: [
          post("direct_instruction", "Bring it inside"),
          post("question_then_action", "Who is at the door"),
          post("short_lines", "Leave a light on"),
          post("scene_then_action", "Do not leave it on the step"),
        ],
      })),
    }
    const parsed = campaignDraftSchema.safeParse(normalizeCampaignDraft(raw))
    assert.equal(parsed.success, true)
    if (!parsed.success) return
    const campaign = parsed.data.campaigns[0]
    assert.match(campaign?.summary || "", /first week of December/)
    assert.equal(campaign?.theme, "crime_trend")
    assert.equal(campaign?.posts[0]?.topic, "Bring it inside")
    assert.equal(campaign?.posts[0]?.messageFormat, "callout")
    assert.equal(campaign?.posts[2]?.messageFormat, "bullets")
    assert.deepEqual(campaign?.creativeBrief?.motifs, ["porch", "packages"])
    assert.ok(Array.isArray(campaign?.creativeBrief?.include))
    assert.ok(Array.isArray(campaign?.creativeBrief?.avoid))
  })
})
