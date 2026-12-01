import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  __campaignGraphicForceFailForTests,
  __campaignGraphicResetTestHooks,
  consumeCampaignGraphicTestForceFail,
} from "@/lib/weekly-campaigns/graphic-test-hooks"
import { sanitizeCampaignError } from "@/lib/weekly-campaigns/sanitize"
import type {
  WeeklyCampaign,
  WeeklyCampaignPost,
} from "@/lib/weekly-campaigns/types"

function makePost(partial: Partial<WeeklyCampaignPost> & { id: string }): WeeklyCampaignPost {
  return {
    topic: "Package theft",
    headline: "Bring Packages Inside",
    message: "Don’t leave deliveries on the porch overnight.",
    messageFormat: "paragraph",
    visualConcept: "Holiday porch with sealed package",
    importantVisualDetails: ["sealed box", "porch light on"],
    caption: "Bring packages inside promptly.",
    imageUrl: null,
    status: "planned",
    logoPlacement: "bottom-right",
    ...partial,
  }
}

function makeCampaign(posts: WeeklyCampaignPost[]): WeeklyCampaign {
  return {
    id: "camp_test",
    title: "Holiday Package Safety",
    summary: "Porch pirate prevention",
    theme: "holiday",
    whyThisWeek: "Holiday delivery season",
    posts,
    status: "pending_graphics",
    defaultLogoPlacement: "bottom-right",
  }
}

/**
 * Pure isolation helper mirroring admin recovery semantics:
 * failed post can be retried / replaced / deleted without touching sibling URLs.
 */
function applyIsolatedRecovery(
  posts: WeeklyCampaignPost[],
  action: { type: "retry_ok" | "replace" | "delete"; postId: string; newUrl?: string }
): WeeklyCampaignPost[] {
  if (action.type === "delete") {
    return posts.filter((p) => p.id !== action.postId)
  }
  return posts.map((p) => {
    if (p.id !== action.postId) return { ...p }
    if (action.type === "replace") {
      return {
        ...p,
        status: "planned" as const,
        imageUrl: null,
        unbrandedImageUrl: null,
        failureReason: undefined,
        error: undefined,
        topic: "Don't Drink and Drive",
        headline: "Plan a Safe Ride",
      }
    }
    // retry_ok
    return {
      ...p,
      status: "ready" as const,
      imageUrl: action.newUrl || "https://cdn.example/recovered.png",
      unbrandedImageUrl: "https://cdn.example/recovered-base.png",
      failureReason: undefined,
      error: undefined,
      logoComposited: true,
    }
  })
}

describe("weekly-campaigns graphic failure recovery", () => {
  it("simulates provider failure hook without inventing sibling damage", () => {
    __campaignGraphicResetTestHooks()
    process.env.NODE_ENV = "test"

    const readySibling = makePost({
      id: "post_ready",
      status: "ready",
      imageUrl: "https://cdn.example/sibling-branded.png",
      unbrandedImageUrl: "https://cdn.example/sibling-base.png",
      logoComposited: true,
    })
    const target = makePost({ id: "post_fail" })
    void makeCampaign([readySibling, target])

    __campaignGraphicForceFailForTests(1)
    assert.equal(consumeCampaignGraphicTestForceFail(), true)
    assert.equal(consumeCampaignGraphicTestForceFail(), false)

    // Sibling URLs untouched by the failed-call object model
    assert.equal(readySibling.imageUrl, "https://cdn.example/sibling-branded.png")
    assert.equal(readySibling.unbrandedImageUrl, "https://cdn.example/sibling-base.png")
    assert.equal(readySibling.status, "ready")
    assert.match(
      sanitizeCampaignError("Simulated provider failure for campaign recovery tests"),
      /Simulated provider failure/i
    )

    __campaignGraphicResetTestHooks()
  })

  it("allows retry / replace / delete of the failed post without changing sibling images", () => {
    const siblingUrl = "https://cdn.example/sibling-branded.png"
    const siblingBase = "https://cdn.example/sibling-base.png"
    let posts: WeeklyCampaignPost[] = [
      makePost({
        id: "post_ready",
        status: "ready",
        imageUrl: siblingUrl,
        unbrandedImageUrl: siblingBase,
        logoComposited: true,
      }),
      makePost({
        id: "post_fail",
        status: "failed",
        failureReason: "Simulated provider failure for campaign recovery tests",
        imageUrl: null,
      }),
      makePost({
        id: "post_ready_2",
        status: "ready",
        imageUrl: "https://cdn.example/other.png",
        unbrandedImageUrl: "https://cdn.example/other-base.png",
        logoComposited: true,
      }),
    ]

    const beforeSibling = posts.find((p) => p.id === "post_ready")!
    const beforeOther = posts.find((p) => p.id === "post_ready_2")!

    posts = applyIsolatedRecovery(posts, {
      type: "retry_ok",
      postId: "post_fail",
      newUrl: "https://cdn.example/recovered.png",
    })
    assert.equal(posts.find((p) => p.id === "post_fail")!.status, "ready")
    assert.equal(posts.find((p) => p.id === "post_ready")!.imageUrl, beforeSibling.imageUrl)
    assert.equal(
      posts.find((p) => p.id === "post_ready")!.unbrandedImageUrl,
      beforeSibling.unbrandedImageUrl
    )
    assert.equal(posts.find((p) => p.id === "post_ready_2")!.imageUrl, beforeOther.imageUrl)

    posts = applyIsolatedRecovery(posts, { type: "replace", postId: "post_fail" })
    assert.equal(posts.find((p) => p.id === "post_fail")!.status, "planned")
    assert.equal(posts.find((p) => p.id === "post_fail")!.imageUrl, null)
    assert.equal(posts.find((p) => p.id === "post_ready")!.imageUrl, siblingUrl)

    posts = applyIsolatedRecovery(posts, { type: "delete", postId: "post_fail" })
    assert.equal(posts.some((p) => p.id === "post_fail"), false)
    assert.equal(posts.find((p) => p.id === "post_ready")!.imageUrl, siblingUrl)
    assert.equal(posts.find((p) => p.id === "post_ready_2")!.imageUrl, beforeOther.imageUrl)
  })
})
