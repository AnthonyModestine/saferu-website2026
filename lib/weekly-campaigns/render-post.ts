import "server-only"

import { generateSafetySocialCaption } from "@/lib/graphic-studio/social-caption"
import { generateCampaignSafetyGraphic } from "@/lib/weekly-campaigns/generate-graphic"
import { sanitizeCampaignError } from "@/lib/weekly-campaigns/sanitize"
import {
  getWeeklyCampaignBatch,
  saveWeeklyCampaignBatch,
} from "@/lib/weekly-campaigns/store"
import {
  MAX_POST_IMAGE_VERSIONS,
  type CampaignImageVersion,
  type CampaignLogoPlacement,
  type WeeklyCampaignBatch,
} from "@/lib/weekly-campaigns/types"

function refreshCampaignStatus(batch: WeeklyCampaignBatch, campaignId: string): void {
  const campaign = batch.campaigns.find((c) => c.id === campaignId)
  if (!campaign) return
  if (campaign.status === "approved" || campaign.status === "rejected") return
  if (campaign.posts.length === 0) {
    campaign.status = "pending_graphics"
    return
  }
  const allReady = campaign.posts.every((p) => p.status === "ready" && p.imageUrl)
  const anyFailed = campaign.posts.some((p) => p.status === "failed")
  if (allReady) campaign.status = "ready"
  else if (anyFailed) campaign.status = "pending_graphics"
  else campaign.status = "pending_graphics"
}

function pushImageVersion(
  versions: CampaignImageVersion[] | undefined,
  next: CampaignImageVersion
): CampaignImageVersion[] {
  return [next, ...(versions || [])].slice(0, MAX_POST_IMAGE_VERSIONS)
}

export async function renderWeeklyCampaignPost(opts: {
  batchId: string
  campaignId: string
  postId: string
  revisionInstructions?: string
  logoPlacement?: CampaignLogoPlacement
  /** When set, abort if the post's renderToken no longer matches (stale). */
  expectedRenderToken?: string
  /** Preview-only simulated provider failure for recovery validation. */
  forceProviderFailure?: boolean
}): Promise<WeeklyCampaignBatch> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")

  const campaign = batch.campaigns.find((c) => c.id === opts.campaignId)
  if (!campaign) throw new Error("Campaign not found")
  if (campaign.status === "approved" || campaign.status === "rejected") {
    throw new Error("This campaign was already decided")
  }

  const post = campaign.posts.find((p) => p.id === opts.postId)
  if (!post) throw new Error("Post not found")

  if (
    opts.expectedRenderToken &&
    post.renderToken &&
    post.renderToken !== opts.expectedRenderToken
  ) {
    throw new Error("Stale render ignored — a newer render is in progress")
  }

  const renderToken = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
  post.status = "rendering"
  post.error = undefined
  post.failureReason = undefined
  post.renderStartedAt = new Date().toISOString()
  post.renderAttempts = (post.renderAttempts || 0) + 1
  post.renderToken = renderToken
  if (opts.revisionInstructions?.trim()) {
    post.revisionInstructions = opts.revisionInstructions.trim()
  }
  if (opts.logoPlacement) {
    post.logoPlacement = opts.logoPlacement
  }
  batch.selectedCampaignId = campaign.id
  await saveWeeklyCampaignBatch(batch)

  try {
    const graphic = await generateCampaignSafetyGraphic({
      campaign,
      post,
      logoPlacement: post.logoPlacement,
      revisionInstructions: post.revisionInstructions,
      weekLabel: batch.weekLabel,
      createdAt: batch.createdAt,
      forceProviderFailure: opts.forceProviderFailure,
    })

    // Re-load to detect concurrent updates / stale token
    const latest = await getWeeklyCampaignBatch(opts.batchId)
    if (!latest) throw new Error("Campaign batch not found")
    const latestCampaign = latest.campaigns.find((c) => c.id === opts.campaignId)
    const latestPost = latestCampaign?.posts.find((p) => p.id === opts.postId)
    if (!latestCampaign || !latestPost) throw new Error("Post not found")
    if (latestPost.renderToken !== renderToken) {
      // Newer render superseded this one — do not overwrite.
      return latest
    }
    if (latestCampaign.status === "approved" || latestCampaign.status === "rejected") {
      return latest
    }

    if (!graphic.ok) {
      const detail = sanitizeCampaignError(graphic.detail || graphic.reason)
      latestPost.status = "failed"
      latestPost.error = detail
      latestPost.failureReason = detail
      latestPost.renderCompletedAt = new Date().toISOString()
      refreshCampaignStatus(latest, latestCampaign.id)
      await saveWeeklyCampaignBatch(latest)
      throw new Error(detail)
    }

    if (latestPost.imageUrl) {
      latestPost.imageVersions = pushImageVersion(latestPost.imageVersions, {
        imageUrl: latestPost.imageUrl,
        unbrandedImageUrl: latestPost.unbrandedImageUrl,
        logoPlacement: latestPost.logoPlacement || "bottom-right",
        createdAt: latestPost.renderCompletedAt || new Date().toISOString(),
        note: "previous",
      })
    }

    latestPost.imageUrl = graphic.brandedImageUrl
    latestPost.unbrandedImageUrl = graphic.unbrandedImageUrl
    latestPost.logoPlacement = graphic.logoPlacement
    latestPost.logoPlacementResolved = graphic.logoPlacementResolved
    latestPost.logoSize = graphic.logoSize
    latestPost.logoComposited = true
    latestPost.graphicStale = false
    latestPost.revisionInstructions = undefined
    latestPost.pendingGraphicPreview = null
    latestPost.renderCompletedAt = new Date().toISOString()

    if (!latestPost.caption.trim()) {
      const captionResult = await generateSafetySocialCaption({
        topic: latestPost.topic,
        headline: latestPost.headline,
        message: latestPost.message,
        agencyName: "a local police or fire department",
      })
      if (captionResult.ok && captionResult.data.trim()) {
        latestPost.caption = captionResult.data.trim()
      }
    }

    latestPost.status = "ready"
    latestPost.error = undefined
    latestPost.failureReason = undefined
    refreshCampaignStatus(latest, latestCampaign.id)
    await saveWeeklyCampaignBatch(latest)
    return latest
  } catch (err) {
    // If we already persisted failure above, rethrow; otherwise mark failed.
    const message = sanitizeCampaignError(err)
    const after = await getWeeklyCampaignBatch(opts.batchId)
    if (after) {
      const c = after.campaigns.find((x) => x.id === opts.campaignId)
      const p = c?.posts.find((x) => x.id === opts.postId)
      if (p && p.renderToken === renderToken && p.status === "rendering") {
        p.status = "failed"
        p.error = message
        p.failureReason = message
        p.renderCompletedAt = new Date().toISOString()
        if (c) refreshCampaignStatus(after, c.id)
        await saveWeeklyCampaignBatch(after)
      }
      if (p?.status === "failed") throw new Error(p.failureReason || message)
    }
    throw err instanceof Error ? err : new Error(message)
  }
}

export async function renderNextPendingPost(
  batchId: string,
  campaignId: string
): Promise<{ batch: WeeklyCampaignBatch; rendered: boolean; remaining: number }> {
  const batch = await getWeeklyCampaignBatch(batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = batch.campaigns.find((c) => c.id === campaignId)
  if (!campaign) throw new Error("Campaign not found")

  batch.selectedCampaignId = campaignId
  await saveWeeklyCampaignBatch(batch)

  const next = campaign.posts.find((p) => p.status === "planned" || p.status === "failed")
  if (!next) {
    refreshCampaignStatus(batch, campaignId)
    await saveWeeklyCampaignBatch(batch)
    return {
      batch,
      rendered: false,
      remaining: 0,
    }
  }

  const updated = await renderWeeklyCampaignPost({
    batchId,
    campaignId,
    postId: next.id,
  })
  const remaining =
    updated.campaigns
      .find((c) => c.id === campaignId)
      ?.posts.filter((p) => p.status === "planned" || p.status === "failed").length ?? 0
  return { batch: updated, rendered: true, remaining }
}

export async function retryCampaignPost(opts: {
  batchId: string
  campaignId: string
  postId: string
  revisionInstructions?: string
  forceProviderFailure?: boolean
}): Promise<WeeklyCampaignBatch> {
  return renderWeeklyCampaignPost({
    batchId: opts.batchId,
    campaignId: opts.campaignId,
    postId: opts.postId,
    revisionInstructions: opts.revisionInstructions,
    forceProviderFailure: opts.forceProviderFailure,
  })
}
