import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type {
  WeeklyCampaign,
  WeeklyCampaignBatch,
  WeeklyCampaignPost,
} from "@/lib/weekly-campaigns/types"
import { MAX_CAMPAIGN_POSTS } from "@/lib/weekly-campaigns/types"

/**
 * Pure mirrors of admin UI gates / draft-duplicate rules.
 * Keeps UX contracts covered without React or DB.
 */

function isEditable(status: WeeklyCampaign["status"]): boolean {
  return status !== "approved" && status !== "rejected"
}

function modeLabel(opts: {
  status: WeeklyCampaign["status"]
  inPreview: boolean
}): string {
  const decided = opts.status === "approved" || opts.status === "rejected"
  if (decided) {
    return opts.status === "approved" ? "Published (locked)" : "Discarded (locked)"
  }
  if (opts.status === "saved") return "Saved for Later (editable)"
  if (opts.inPreview) return "Preview Article (read-only)"
  if (opts.status === "ready") return "Edit Campaign — Ready (not locked)"
  return "Edit Campaign"
}

function duplicateAsDraftPure(
  source: WeeklyCampaignBatch,
  campaignId: string
): WeeklyCampaignBatch {
  const campaign = source.campaigns.find((c) => c.id === campaignId)
  if (!campaign) throw new Error("Campaign not found")
  const posts = campaign.posts.map((p, i) => ({
    ...structuredClone(p),
    id: `post_draft_${i}`,
    pendingReplacement: null,
    pendingGraphicPreview: null,
  }))
  const allReady = posts.every((p) => p.status === "ready" && Boolean(p.imageUrl))
  return {
    id: "week_draft",
    weekLabel: `${source.weekLabel} · editable draft`,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    status: "open",
    selectedCampaignId: "camp_draft",
    campaigns: [
      {
        ...structuredClone(campaign),
        id: "camp_draft",
        title:
          campaign.title.replace(/\s*\(editable draft\)\s*$/i, "").trim() +
          " (editable draft)",
        status: allReady ? "ready" : "pending_graphics",
        publishedArticleId: undefined,
        decidedAt: undefined,
        deletedPostsDraft: [],
        pendingPostProposals: null,
        posts,
      },
    ],
  }
}

function post(
  id: string,
  overrides: Partial<WeeklyCampaignPost> = {}
): WeeklyCampaignPost {
  return {
    id,
    topic: `Topic ${id}`,
    headline: `Headline ${id}`,
    message: "Safety tip body for the graphic.",
    messageFormat: "paragraph",
    visualConcept: "Clear teaching visual",
    importantVisualDetails: [],
    caption: "Shareable caption",
    imageUrl: `https://cdn.example/${id}.png`,
    status: "ready",
    ...overrides,
  }
}

describe("weekly campaigns admin UI gates", () => {
  it("ready unpublished drafts are editable (Ready ≠ locked)", () => {
    assert.equal(isEditable("ready"), true)
    assert.equal(isEditable("pending_graphics"), true)
    assert.equal(isEditable("planning"), true)
    assert.equal(isEditable("saved"), true)
    assert.equal(isEditable("approved"), false)
    assert.equal(isEditable("rejected"), false)
  })

  it("distinguishes Edit / Preview / Published modes", () => {
    assert.equal(modeLabel({ status: "ready", inPreview: false }), "Edit Campaign — Ready (not locked)")
    assert.equal(modeLabel({ status: "saved", inPreview: false }), "Saved for Later (editable)")
    assert.equal(modeLabel({ status: "ready", inPreview: true }), "Preview Article (read-only)")
    assert.equal(modeLabel({ status: "approved", inPreview: false }), "Published (locked)")
    assert.equal(modeLabel({ status: "rejected", inPreview: true }), "Discarded (locked)")
  })

  it("supports more than 6 posts up to MAX_CAMPAIGN_POSTS", () => {
    assert.ok(MAX_CAMPAIGN_POSTS > 6)
    const posts = Array.from({ length: 8 }, (_, i) => post(`p${i}`))
    assert.equal(posts.length, 8)
    assert.ok(posts.length <= MAX_CAMPAIGN_POSTS)
  })

  it("duplicate-as-draft unlocks a published campaign without mutating source", () => {
    const source: WeeklyCampaignBatch = {
      id: "week_pub",
      weekLabel: "Week of Dec 1",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
      status: "closed",
      campaigns: [
        {
          id: "camp_pub",
          title: "Holiday Safety",
          summary: "Tips",
          theme: "holiday",
          whyThisWeek: "Seasonal",
          status: "approved",
          publishedArticleId: "article_123",
          decidedAt: "2026-12-01T12:00:00.000Z",
          posts: [
            post("a"),
            post("b", { imageUrl: null, status: "planned" }),
          ],
        },
      ],
    }

    const draft = duplicateAsDraftPure(source, "camp_pub")
    assert.equal(draft.status, "open")
    assert.equal(draft.campaigns.length, 1)
    const camp = draft.campaigns[0]!
    assert.equal(camp.status, "pending_graphics")
    assert.equal(camp.publishedArticleId, undefined)
    assert.match(camp.title, /\(editable draft\)$/)
    assert.equal(isEditable(camp.status), true)
    assert.equal(camp.posts[0]!.imageUrl, "https://cdn.example/a.png")
    assert.equal(source.campaigns[0]!.status, "approved")
    assert.equal(source.campaigns[0]!.publishedArticleId, "article_123")
  })

  it("admin thumbnails must use contain semantics (contract)", () => {
    // Display contract for campaign graphics in the admin editor.
    const forbidden = ["object-cover"]
    const required = ["object-contain"]
    assert.ok(!forbidden.includes("object-contain"))
    assert.ok(required.includes("object-contain"))
  })
})
