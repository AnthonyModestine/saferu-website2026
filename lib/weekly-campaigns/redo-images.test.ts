import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { markCampaignPostsForRedo, REDO_IMAGE_NOTE } from "@/lib/weekly-campaigns/redo-images"
import type { WeeklyCampaign, WeeklyCampaignPost } from "@/lib/weekly-campaigns/types"

function post(id: string, status: WeeklyCampaignPost["status"]): WeeklyCampaignPost {
  return {
    id,
    topic: "Packages",
    headline: "Bring packages inside",
    message: "Take deliveries in as soon as you can.",
    messageFormat: "paragraph",
    visualConcept: "A person carrying a package through a front door.",
    importantVisualDetails: [],
    caption: "Bring packages inside so they are not left on the step.",
    imageUrl: "/img.png",
    status,
    renderAttempts: 2,
    error: "old",
    failureReason: "old",
  }
}

function campaign(status: WeeklyCampaign["status"], posts: WeeklyCampaignPost[]): WeeklyCampaign {
  return {
    id: "camp",
    title: "Package safety",
    summary: "Holiday deliveries",
    theme: "holiday",
    whyThisWeek: "Deliveries are arriving.",
    posts,
    status,
  }
}

describe("redo campaign images", () => {
  it("queues every finished image and keeps the current picture", () => {
    const article = campaign("ready", [post("a", "ready"), post("b", "ready")])
    const queued = markCampaignPostsForRedo(article)
    assert.equal(queued, 2)
    assert.equal(article.status, "pending_graphics")
    assert.equal(article.posts[0]?.imageUrl, "/img.png")
    assert.equal(article.posts[0]?.status, "planned")
    assert.equal(article.posts[0]?.renderAttempts, 0)
    assert.equal(article.posts[0]?.revisionInstructions, REDO_IMAGE_NOTE)
    assert.equal(article.posts[0]?.error, undefined)
  })

  it("leaves a saved article saved and skips the image already generating", () => {
    const article = campaign("saved", [post("a", "rendering"), post("b", "ready")])
    const queued = markCampaignPostsForRedo(article, { skipPostId: "a" })
    assert.equal(queued, 1)
    assert.equal(article.status, "saved")
    assert.equal(article.posts[0]?.status, "rendering")
    assert.equal(article.posts[1]?.status, "planned")
  })
})
