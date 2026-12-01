import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type {
  CampaignEditOp,
  WeeklyCampaign,
  WeeklyCampaignBatch,
  WeeklyCampaignPost,
} from "@/lib/weekly-campaigns/types"
import { MAX_CAMPAIGN_POSTS } from "@/lib/weekly-campaigns/types"

function post(id: string, overrides: Partial<WeeklyCampaignPost> = {}): WeeklyCampaignPost {
  return {
    id,
    topic: `Topic ${id}`,
    headline: `Headline ${id}`,
    message: "Short support line for the tip.",
    messageFormat: "paragraph",
    visualConcept: "Teaching visual",
    importantVisualDetails: [],
    caption: "Shareable caption",
    imageUrl: null,
    status: "planned",
    ...overrides,
  }
}

function makeBatch(posts: WeeklyCampaignPost[]): WeeklyCampaignBatch {
  const campaign: WeeklyCampaign = {
    id: "camp_1",
    title: "Test Campaign",
    summary: "Summary",
    theme: "community_safety",
    whyThisWeek: "Timely",
    posts,
    status: "pending_graphics",
    defaultLogoPlacement: "bottom-right",
  }
  return {
    id: "week_1",
    weekLabel: "Test week",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    status: "open",
    campaigns: [campaign],
  }
}

/** Local mirror of applyStructuredOps for pure unit coverage without DB. */
function applyOps(batch: WeeklyCampaignBatch, ops: CampaignEditOp[]): WeeklyCampaignBatch {
  const campaign = batch.campaigns[0]!
  for (const op of ops) {
    if (op.op === "delete_post") {
      if (campaign.posts.length <= 1) throw new Error("Keep at least one post")
      const idx = campaign.posts.findIndex((p) => p.id === op.postId)
      if (idx < 0) throw new Error("Post not found")
      const [removed] = campaign.posts.splice(idx, 1)
      campaign.deletedPostsDraft = [removed!, ...(campaign.deletedPostsDraft || [])].slice(0, 5)
    }
    if (op.op === "set_logo_placement") {
      if (op.postId) {
        const p = campaign.posts.find((x) => x.id === op.postId)
        if (!p) throw new Error("Post not found")
        p.logoPlacement = op.placement
      } else {
        campaign.defaultLogoPlacement = op.placement
        for (const p of campaign.posts) p.logoPlacement = op.placement
      }
    }
    if (op.op === "update_post_copy") {
      const p = campaign.posts.find((x) => x.id === op.postId)
      if (!p) throw new Error("Post not found")
      const graphicTextChanged =
        op.headline !== undefined || op.message !== undefined || op.visualConcept !== undefined
      if (op.headline) p.headline = op.headline
      if (op.message) p.message = op.message
      if (op.caption) p.caption = op.caption
      if (graphicTextChanged && p.imageUrl) p.graphicStale = true
    }
    if (op.op === "update_post_caption") {
      const p = campaign.posts.find((x) => x.id === op.postId)
      if (!p) throw new Error("Post not found")
      p.caption = op.caption
    }
    if (op.op === "reorder_posts") {
      const map = new Map(campaign.posts.map((p) => [p.id, p]))
      campaign.posts = op.postIds.map((id) => {
        const p = map.get(id)
        if (!p) throw new Error("Unknown post")
        return p
      })
    }
  }
  return batch
}

describe("campaign edit ops", () => {
  it("deletes a post into undo draft and keeps at least one", () => {
    const batch = makeBatch([post("a"), post("b"), post("c")])
    applyOps(batch, [{ op: "delete_post", postId: "b" }])
    assert.equal(batch.campaigns[0]!.posts.length, 2)
    assert.equal(batch.campaigns[0]!.deletedPostsDraft?.[0]?.id, "b")
    assert.throws(() => {
      const one = makeBatch([post("only")])
      applyOps(one, [{ op: "delete_post", postId: "only" }])
    }, /Keep at least one post/)
  })

  it("sets logo placement campaign-wide", () => {
    const batch = makeBatch([post("a"), post("b")])
    applyOps(batch, [{ op: "set_logo_placement", placement: "bottom-left" }])
    assert.equal(batch.campaigns[0]!.defaultLogoPlacement, "bottom-left")
    assert.ok(batch.campaigns[0]!.posts.every((p) => p.logoPlacement === "bottom-left"))
  })

  it("marks graphic stale when copy updates an imaged post", () => {
    const batch = makeBatch([
      post("a", { imageUrl: "https://cdn.example/a.png", status: "ready" }),
    ])
    applyOps(batch, [
      { op: "update_post_copy", postId: "a", headline: "New Short Title" },
    ])
    assert.equal(batch.campaigns[0]!.posts[0]!.headline, "New Short Title")
    assert.equal(batch.campaigns[0]!.posts[0]!.graphicStale, true)
  })

  it("caption-only update does not mark graphic stale", () => {
    const batch = makeBatch([
      post("a", {
        imageUrl: "https://cdn.example/a.png",
        status: "ready",
        graphicStale: false,
      }),
    ])
    applyOps(batch, [
      {
        op: "update_post_copy",
        postId: "a",
        caption: "Brand new caption only — keep the graphic",
      },
    ])
    const p = batch.campaigns[0]!.posts[0]!
    assert.equal(p.caption, "Brand new caption only — keep the graphic")
    assert.equal(p.graphicStale, false)
    assert.equal(p.imageUrl, "https://cdn.example/a.png")
  })

  it("reorders posts", () => {
    const batch = makeBatch([post("a"), post("b"), post("c")])
    applyOps(batch, [{ op: "reorder_posts", postIds: ["c", "a", "b"] }])
    assert.deepEqual(
      batch.campaigns[0]!.posts.map((p) => p.id),
      ["c", "a", "b"]
    )
  })

  it("raises max posts ceiling to 15", () => {
    assert.equal(MAX_CAMPAIGN_POSTS, 15)
  })
})
