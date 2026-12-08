import "server-only"

import { addArticle, addPost, generateId, isCmsArticle } from "@/lib/cms-additions"
import { nextSimpleCampaignArticleSlug } from "@/lib/weekly-campaigns/article-slug"
import { loadCmsAdditions, persistAdditions } from "@/lib/cms-additions-persist"
import { baseArticleExists } from "@/lib/content-merged"
import { setArticlePublished } from "@/lib/content-visibility"
import { loadVisibility, persistVisibility } from "@/lib/content-visibility-persist"
import { revalidateContentPages } from "@/lib/revalidate-content"
import { shortArticleBlurb } from "@/lib/article-blurb"
import { campaignPublishGateError } from "@/lib/weekly-campaigns/publish-gate"
import { ensureCampaignCaptionHashtags } from "@/lib/weekly-campaigns/social-hashtags"
import {
  getWeeklyCampaignBatch,
  saveWeeklyCampaignBatch,
} from "@/lib/weekly-campaigns/store"
import type {
  CampaignIntendedPublishPreset,
  WeeklyCampaignBatch,
} from "@/lib/weekly-campaigns/types"

const CATEGORY_ID = "whats-new"
const SUBCATEGORY_ID = "latest"

function resolveIntendedPublishAt(
  preset: CampaignIntendedPublishPreset | undefined,
  customIso: string | null | undefined,
  now = new Date()
): string | null {
  if (!preset || preset === "none") return null
  if (preset === "custom") {
    if (!customIso?.trim()) return null
    const d = new Date(customIso)
    return Number.isNaN(d.getTime()) ? null : d.toISOString()
  }
  const d = new Date(now)
  if (preset === "next_week") d.setDate(d.getDate() + 7)
  else if (preset === "two_weeks") d.setDate(d.getDate() + 14)
  else if (preset === "next_month") d.setMonth(d.getMonth() + 1)
  return d.toISOString()
}

function refreshBatchOpenClosed(batch: WeeklyCampaignBatch): void {
  // Keep batch open while any campaign is still editable / saved.
  const anyActive = batch.campaigns.some(
    (c) =>
      c.status === "planning" ||
      c.status === "pending_graphics" ||
      c.status === "ready" ||
      c.status === "saved"
  )
  batch.status = anyActive ? "open" : "closed"
}

export async function decideWeeklyCampaign(opts: {
  batchId: string
  campaignId: string
  decision: "approve" | "reject" | "save" | "unsave"
  intendedPublishPreset?: CampaignIntendedPublishPreset
  intendedPublishAt?: string | null
}): Promise<{ batch: WeeklyCampaignBatch; articleId?: string; articlePath?: string }> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")

  const campaign = batch.campaigns.find((c) => c.id === opts.campaignId)
  if (!campaign) throw new Error("Campaign not found")

  if (opts.decision === "save") {
    if (campaign.status === "approved") {
      throw new Error("Published campaigns cannot be moved to Saved — duplicate as draft first")
    }
    campaign.status = "saved"
    campaign.savedAt = new Date().toISOString()
    campaign.decidedAt = undefined
    campaign.intendedPublishPreset = opts.intendedPublishPreset || "none"
    campaign.intendedPublishAt = resolveIntendedPublishAt(
      campaign.intendedPublishPreset,
      opts.intendedPublishAt
    )
    refreshBatchOpenClosed(batch)
    await saveWeeklyCampaignBatch(batch)
    return { batch }
  }

  if (opts.decision === "unsave") {
    if (campaign.status !== "saved") {
      throw new Error("This article is not in Saved")
    }
    const allReady = campaign.posts.every((p) => p.status === "ready" && p.imageUrl)
    campaign.status = allReady ? "ready" : "pending_graphics"
    campaign.savedAt = undefined
    refreshBatchOpenClosed(batch)
    await saveWeeklyCampaignBatch(batch)
    return { batch }
  }

  if (campaign.status === "approved") {
    throw new Error("This campaign was already published")
  }

  if (opts.decision === "reject") {
    campaign.status = "rejected"
    campaign.decidedAt = new Date().toISOString()
    // Discard only this campaign — siblings stay untouched.
    refreshBatchOpenClosed(batch)
    await saveWeeklyCampaignBatch(batch)
    return { batch }
  }

  // approve — ready or saved drafts with every post ready; never auto-pick siblings.
  const allReady = campaign.posts.every((p) => p.status === "ready" && p.imageUrl)
  if (!allReady) {
    throw new Error("Finish building all graphics before approving this campaign")
  }
  if (
    campaign.status !== "ready" &&
    campaign.status !== "saved" &&
    campaign.status !== "pending_graphics"
  ) {
    throw new Error("This campaign cannot be published from its current state")
  }

  // See publish-gate.ts for NEW vs LEGACY branding rules.
  const gateError = campaignPublishGateError(campaign)
  if (gateError) throw new Error(gateError)

  await Promise.all([loadCmsAdditions(), loadVisibility()])

  const articleId = nextSimpleCampaignArticleSlug(campaign.title, (id) =>
    isCmsArticle(CATEGORY_ID, SUBCATEGORY_ID, id) ||
    baseArticleExists(CATEGORY_ID, SUBCATEGORY_ID, id)
  )

  const created = addArticle({
    categoryId: CATEGORY_ID,
    subcategoryId: SUBCATEGORY_ID,
    id: articleId,
    title: campaign.title,
    description: shortArticleBlurb(campaign.summary.trim() || campaign.whyThisWeek.trim()),
  })
  if (!created) throw new Error("Could not create What's New article")

  for (const post of campaign.posts) {
    const raw = post.caption.trim()
    if (!raw) {
      throw new Error(
        `Post "${post.headline}" is missing an OpenAI social caption. Rewrite the caption before publishing.`
      )
    }
    const caption = ensureCampaignCaptionHashtags(raw)
    const twitter = ensureCampaignCaptionHashtags(
      raw.length > 240 ? `${raw.slice(0, 240).trim()}…` : raw
    ).slice(0, 280)
    addPost({
      categoryId: CATEGORY_ID,
      subcategoryId: SUBCATEGORY_ID,
      articleId,
      id: generateId("post", post.headline),
      title: post.headline,
      image: post.imageUrl || undefined,
      message: caption,
      captions: {
        facebook: caption,
        instagram: caption,
        twitter,
      },
    })
  }

  setArticlePublished(CATEGORY_ID, SUBCATEGORY_ID, articleId, true)
  await Promise.all([persistAdditions(), persistVisibility()])
  revalidateContentPages(CATEGORY_ID, SUBCATEGORY_ID)

  campaign.status = "approved"
  campaign.publishedArticleId = articleId
  campaign.decidedAt = new Date().toISOString()
  campaign.savedAt = undefined

  // Publishing one campaign must NOT reject/delete/lock siblings.
  refreshBatchOpenClosed(batch)

  await saveWeeklyCampaignBatch(batch)
  return {
    batch,
    articleId,
    articlePath: `/whats-new/${articleId}`,
  }
}

/** Recover a discarded (rejected) campaign back to an editable draft. */
export async function recoverRejectedCampaign(opts: {
  batchId: string
  campaignId: string
}): Promise<WeeklyCampaignBatch> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = batch.campaigns.find((c) => c.id === opts.campaignId)
  if (!campaign) throw new Error("Campaign not found")
  if (campaign.status !== "rejected") {
    throw new Error("Only discarded campaigns can be recovered as drafts")
  }
  const allReady = campaign.posts.every((p) => p.status === "ready" && p.imageUrl)
  campaign.status = allReady ? "ready" : "pending_graphics"
  campaign.decidedAt = undefined
  campaign.publishedArticleId = undefined
  refreshBatchOpenClosed(batch)
  await saveWeeklyCampaignBatch(batch)
  return batch
}
