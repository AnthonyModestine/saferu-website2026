import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type {
  CampaignIntendedPublishPreset,
  WeeklyCampaign,
  WeeklyCampaignBatch,
  WeeklyCampaignPost,
} from "@/lib/weekly-campaigns/types"

/**
 * Pure mirrors of publish / save-for-later sibling rules.
 * Ensures approving one campaign never rejects siblings.
 */

function post(id: string, status: WeeklyCampaignPost["status"] = "ready"): WeeklyCampaignPost {
  return {
    id,
    topic: `Topic ${id}`,
    headline: `Headline ${id}`,
    message: "Safety tip",
    messageFormat: "paragraph",
    visualConcept: "Visual",
    importantVisualDetails: [],
    caption: "Caption",
    imageUrl: status === "ready" ? `https://cdn.example/${id}.png` : null,
    status,
    logoComposited: status === "ready" ? true : undefined,
  }
}

function campaign(
  id: string,
  status: WeeklyCampaign["status"],
  posts: WeeklyCampaignPost[]
): WeeklyCampaign {
  return {
    id,
    title: `Campaign ${id}`,
    summary: "Summary",
    theme: "holiday",
    whyThisWeek: "Why",
    posts,
    status,
  }
}

function applyDecision(
  batch: WeeklyCampaignBatch,
  campaignId: string,
  decision: "approve" | "reject" | "save",
  preset: CampaignIntendedPublishPreset = "none"
): WeeklyCampaignBatch {
  const next = structuredClone(batch)
  const camp = next.campaigns.find((c) => c.id === campaignId)
  if (!camp) throw new Error("missing")
  if (decision === "save") {
    camp.status = "saved"
    camp.savedAt = new Date().toISOString()
    camp.intendedPublishPreset = preset
    camp.intendedPublishAt = null
  } else if (decision === "reject") {
    camp.status = "rejected"
    camp.decidedAt = new Date().toISOString()
  } else {
    camp.status = "approved"
    camp.publishedArticleId = "art_demo"
    camp.decidedAt = new Date().toISOString()
  }
  // Publishing / discarding one must NOT touch siblings.
  const anyActive = next.campaigns.some(
    (c) =>
      c.status === "planning" ||
      c.status === "pending_graphics" ||
      c.status === "ready" ||
      c.status === "saved"
  )
  next.status = anyActive ? "open" : "closed"
  return next
}

function recoverRejected(batch: WeeklyCampaignBatch, campaignId: string): WeeklyCampaignBatch {
  const next = structuredClone(batch)
  const camp = next.campaigns.find((c) => c.id === campaignId)
  if (!camp || camp.status !== "rejected") throw new Error("not rejected")
  const allReady = camp.posts.every((p) => p.status === "ready" && p.imageUrl)
  camp.status = allReady ? "ready" : "pending_graphics"
  camp.decidedAt = undefined
  next.status = "open"
  return next
}

describe("weekly campaigns publish siblings", () => {
  it("approve does not reject sibling campaigns", () => {
    const batch: WeeklyCampaignBatch = {
      id: "week_1",
      weekLabel: "Week of Nov 30, 2026",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: "open",
      campaigns: [
        campaign("a", "ready", [post("a1"), post("a2")]),
        campaign("b", "ready", [post("b1"), post("b2")]),
        campaign("c", "pending_graphics", [post("c1", "planned")]),
      ],
    }
    const next = applyDecision(batch, "a", "approve")
    assert.equal(next.campaigns.find((c) => c.id === "a")?.status, "approved")
    assert.equal(next.campaigns.find((c) => c.id === "b")?.status, "ready")
    assert.equal(next.campaigns.find((c) => c.id === "c")?.status, "pending_graphics")
    assert.equal(next.status, "open")
  })

  it("save for later keeps campaign editable and batch open", () => {
    const batch: WeeklyCampaignBatch = {
      id: "week_1",
      weekLabel: "Week of Nov 30, 2026",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: "open",
      campaigns: [campaign("a", "ready", [post("a1")])],
    }
    const next = applyDecision(batch, "a", "save", "next_week")
    const saved = next.campaigns[0]!
    assert.equal(saved.status, "saved")
    assert.equal(saved.intendedPublishPreset, "next_week")
    assert.ok(saved.savedAt)
    assert.equal(next.status, "open")
  })

  it("discard only locks the discarded campaign", () => {
    const batch: WeeklyCampaignBatch = {
      id: "week_1",
      weekLabel: "Week of Nov 30, 2026",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: "open",
      campaigns: [
        campaign("a", "ready", [post("a1")]),
        campaign("b", "ready", [post("b1")]),
      ],
    }
    const next = applyDecision(batch, "a", "reject")
    assert.equal(next.campaigns.find((c) => c.id === "a")?.status, "rejected")
    assert.equal(next.campaigns.find((c) => c.id === "b")?.status, "ready")
    assert.equal(next.status, "open")
  })

  it("recovers rejected campaigns as drafts", () => {
    const batch: WeeklyCampaignBatch = {
      id: "week_1",
      weekLabel: "Week of Nov 30, 2026",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: "closed",
      campaigns: [campaign("a", "rejected", [post("a1")])],
    }
    const next = recoverRejected(batch, "a")
    assert.equal(next.campaigns[0]?.status, "ready")
    assert.equal(next.status, "open")
  })
})
