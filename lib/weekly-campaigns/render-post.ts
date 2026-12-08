import "server-only"

import { agencyCopyRules, agencyVoiceName, articleGoalLines } from "@/lib/weekly-campaigns/agency-voice"
import { generateCampaignSocialCaption } from "@/lib/weekly-campaigns/social-caption"
import { ensureCampaignCaptionHashtags } from "@/lib/weekly-campaigns/social-hashtags"
import { focusCampaignPostOnArticle } from "@/lib/weekly-campaigns/focus-post"
import { generateCampaignSafetyGraphic } from "@/lib/weekly-campaigns/generate-graphic"
import { markCampaignPostsForRedo, REDO_IMAGE_NOTE } from "@/lib/weekly-campaigns/redo-images"
import {
  formatCampaignGraphicFailure,
  sanitizeCampaignError,
} from "@/lib/weekly-campaigns/sanitize"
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
  // Saved / published / discarded stay put until an explicit decide action.
  if (
    campaign.status === "approved" ||
    campaign.status === "rejected" ||
    campaign.status === "saved"
  ) {
    return
  }
  if (campaign.posts.length === 0) {
    campaign.status = "pending_graphics"
    return
  }
  const allReady = campaign.posts.every((p) => p.status === "ready" && p.imageUrl)
  if (allReady) campaign.status = "ready"
  else campaign.status = "pending_graphics"
}

/** Match the platform maxDuration so a killed run unblocks the next post. */
const GENERATION_LOCK_STALE_MS = 5 * 60 * 1000

function releaseOwnLock(batch: WeeklyCampaignBatch, postId: string): void {
  if (!batch.generationLock || batch.generationLock.postId === postId) {
    batch.generationLock = null
  }
}

function lockedPost(batch: WeeklyCampaignBatch): WeeklyCampaignBatch["campaigns"][number]["posts"][number] | null {
  const lock = batch.generationLock
  if (!lock) return null
  for (const campaign of batch.campaigns) {
    if (campaign.id !== lock.campaignId) continue
    return campaign.posts.find((post) => post.id === lock.postId) || null
  }
  return null
}

function clearStaleGenerationLock(batch: WeeklyCampaignBatch): void {
  const lock = batch.generationLock
  if (!lock) return
  const started = Date.parse(lock.startedAt)
  if (!Number.isFinite(started) || Date.now() - started > GENERATION_LOCK_STALE_MS) {
    batch.generationLock = null
    return
  }
  const post = lockedPost(batch)
  // A lock whose post is not actually rendering was left behind by a finished request.
  if (!post || post.status !== "rendering") batch.generationLock = null
}

/**
 * Posts still marked "rendering" with no live lock are stuck (timeout / killed
 * function). Reset them so Generate can resume — remaining must not drop to 0 early.
 */
function recoverStuckRenderingPosts(batch: WeeklyCampaignBatch): boolean {
  clearStaleGenerationLock(batch)
  const lockPostId = batch.generationLock?.postId ?? null
  let changed = false
  for (const campaign of batch.campaigns) {
    for (const post of campaign.posts) {
      if (post.status !== "rendering") continue
      if (lockPostId && post.id === lockPostId) continue
      post.status = "planned"
      post.error = undefined
      post.failureReason = undefined
      changed = true
    }
  }
  return changed
}

function pendingGraphicsCount(
  campaign: WeeklyCampaignBatch["campaigns"][number]
): number {
  return campaign.posts.filter(
    (p) =>
      p.status === "planned" || p.status === "failed" || p.status === "rendering"
  ).length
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

  clearStaleGenerationLock(batch)
  if (
    batch.generationLock &&
    batch.generationLock.campaignId === opts.campaignId &&
    batch.generationLock.postId === opts.postId &&
    post.status === "rendering"
  ) {
    const age = Date.now() - Date.parse(batch.generationLock.startedAt)
    if (Number.isFinite(age) && age < GENERATION_LOCK_STALE_MS) {
      throw new Error(
        "Another graphic is already generating for this batch. Wait for it to finish (cost control — no concurrent gens)."
      )
    }
  }
  if (
    batch.generationLock &&
    !(
      batch.generationLock.campaignId === opts.campaignId &&
      batch.generationLock.postId === opts.postId
    )
  ) {
    throw new Error(
      "Another graphic is already generating for this batch. Wait for it to finish (cost control — no concurrent gens)."
    )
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
  batch.generationLock = {
    campaignId: opts.campaignId,
    postId: opts.postId,
    startedAt: new Date().toISOString(),
  }
  // Regenerating a graphic must not remove an article the editor chose to save.
  if (campaign.status === "ready") {
    campaign.status = "pending_graphics"
  }
  await saveWeeklyCampaignBatch(batch)

  const revision = post.revisionInstructions?.trim() || ""
  const editorWroteTheWords = revision.length > 0 && revision !== REDO_IMAGE_NOTE
  if (!editorWroteTheWords) {
    const focused = await focusCampaignPostOnArticle(campaign, post)
    if (focused) {
      const latestCopy = await getWeeklyCampaignBatch(opts.batchId)
      const latestPost = latestCopy?.campaigns
        .find((item) => item.id === opts.campaignId)
        ?.posts.find((item) => item.id === opts.postId)
      if (latestCopy && latestPost && latestPost.renderToken === renderToken) {
        latestPost.headline = post.headline
        latestPost.message = post.message
        latestPost.caption = post.caption
        latestPost.messageFormat = post.messageFormat
        await saveWeeklyCampaignBatch(latestCopy)
      }
    }
  }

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
      releaseOwnLock(latest, opts.postId)
      await saveWeeklyCampaignBatch(latest)
      return latest
    }

    if (!graphic.ok) {
      const detail = formatCampaignGraphicFailure(graphic.reason, graphic.detail)
      latestPost.status = "failed"
      latestPost.error = detail
      latestPost.failureReason = detail
      latestPost.renderCompletedAt = new Date().toISOString()
      releaseOwnLock(latest, opts.postId)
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
    latestPost.logoSource = graphic.logoSource
    latestPost.imageModel = graphic.generationModel
    latestPost.visualQaModel = graphic.visualQaModel
    latestPost.graphicStale = false
    if (graphic.logoSource === "programmatic_composite_last_resort") {
      console.warn(
        `[weekly-campaigns] Post ${latestPost.id} used last-resort logo overlay` +
          (graphic.reviewWarning ? `: ${graphic.reviewWarning}` : "")
      )
    }
    latestPost.revisionInstructions = undefined
    latestPost.pendingGraphicPreview = null
    latestPost.renderCompletedAt = new Date().toISOString()

    // Always (re)write the social caption with OpenAI — agency voice, not SaferU ads.
    const captionResult = await generateCampaignSocialCaption({
      topic: latestPost.topic,
      headline: latestPost.headline,
      message: latestPost.message,
      agencyName: agencyVoiceName(latestCampaign.agencyAudience),
      agencyVoiceBrief: `${articleGoalLines(latestCampaign)}\n${agencyCopyRules(latestCampaign.agencyAudience)}\nThe social message must serve the goal of this article and sound like that department wrote it.`,
    })
    if (captionResult.ok && captionResult.data.trim()) {
      latestPost.caption = ensureCampaignCaptionHashtags(captionResult.data.trim())
    } else if (latestPost.caption.trim()) {
      latestPost.caption = ensureCampaignCaptionHashtags(latestPost.caption)
    }

    latestPost.status = "ready"
    latestPost.error = undefined
    latestPost.failureReason = undefined
    releaseOwnLock(latest, opts.postId)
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
        releaseOwnLock(after, opts.postId)
        if (c) refreshCampaignStatus(after, c.id)
        await saveWeeklyCampaignBatch(after)
      } else if (after.generationLock?.postId === opts.postId) {
        releaseOwnLock(after, opts.postId)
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
): Promise<{
  batch: WeeklyCampaignBatch
  rendered: boolean
  remaining: number
  busy?: boolean
  renderedPostId?: string
  renderDurationMs?: number
  /** Soft per-post failure — client should continue to next post. */
  failed?: boolean
  error?: string
}> {
  const batch = await getWeeklyCampaignBatch(batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = batch.campaigns.find((c) => c.id === campaignId)
  if (!campaign) throw new Error("Campaign not found")

  const recovered = recoverStuckRenderingPosts(batch)
  batch.selectedCampaignId = campaignId
  if (recovered) await saveWeeklyCampaignBatch(batch)

  // Cost control: never start a second concurrent gen for this batch.
  if (batch.generationLock) {
    await saveWeeklyCampaignBatch(batch)
    return {
      batch,
      rendered: false,
      remaining: pendingGraphicsCount(campaign),
      busy: true,
    }
  }

  const next = campaign.posts.find(
    (p) => p.status === "planned" || p.status === "failed" || p.status === "rendering"
  )
  if (!next) {
    refreshCampaignStatus(batch, campaignId)
    await saveWeeklyCampaignBatch(batch)
    return {
      batch,
      rendered: false,
      remaining: 0,
    }
  }

  const renderedPostId = next.id
  try {
    const updated = await renderWeeklyCampaignPost({
      batchId,
      campaignId,
      postId: next.id,
    })
    const liveCampaign = updated.campaigns.find((c) => c.id === campaignId)
    const livePost = liveCampaign?.posts.find((p) => p.id === renderedPostId)
    let renderDurationMs: number | undefined
    if (livePost?.renderStartedAt && livePost.renderCompletedAt) {
      const ms =
        new Date(livePost.renderCompletedAt).getTime() -
        new Date(livePost.renderStartedAt).getTime()
      if (Number.isFinite(ms) && ms > 0) renderDurationMs = ms
    }
    const remaining = liveCampaign ? pendingGraphicsCount(liveCampaign) : 0
    const failed = livePost?.status === "failed"
    return {
      batch: updated,
      rendered: !failed,
      remaining,
      renderedPostId,
      renderDurationMs,
      failed: failed || undefined,
      error: failed
        ? sanitizeCampaignError(livePost?.failureReason || livePost?.error)
        : undefined,
    }
  } catch (err) {
    // Persist failure already handled inside renderWeeklyCampaignPost; return
    // a soft failure so the client can continue to the next post (no 500 abort).
    const after = (await getWeeklyCampaignBatch(batchId)) || batch
    const liveCampaign = after.campaigns.find((c) => c.id === campaignId)
    const livePost = liveCampaign?.posts.find((p) => p.id === renderedPostId)
    return {
      batch: after,
      rendered: false,
      remaining: liveCampaign ? pendingGraphicsCount(liveCampaign) : 0,
      renderedPostId,
      failed: true,
      error:
        sanitizeCampaignError(
          livePost?.failureReason || livePost?.error || err,
          "Graphic generation failed"
        ),
    }
  }
}

/** Next unfinished post across ALL campaigns in a batch (auto-generate-all). */
export async function renderNextPendingPostInBatch(
  batchId: string
): Promise<{
  batch: WeeklyCampaignBatch
  rendered: boolean
  remaining: number
  campaignId?: string
  busy?: boolean
  failed?: boolean
  error?: string
}> {
  const batch = await getWeeklyCampaignBatch(batchId)
  if (!batch) throw new Error("Campaign batch not found")
  recoverStuckRenderingPosts(batch)

  if (batch.generationLock) {
    const remaining = batch.campaigns.reduce((sum, c) => {
      if (c.status === "approved" || c.status === "rejected") return sum
      return sum + pendingGraphicsCount(c)
    }, 0)
    return { batch, rendered: false, remaining, busy: true }
  }

  for (const campaign of batch.campaigns) {
    if (campaign.status === "approved" || campaign.status === "rejected") continue
    const next = campaign.posts.find(
      (p) => p.status === "planned" || p.status === "failed" || p.status === "rendering"
    )
    if (!next) {
      refreshCampaignStatus(batch, campaign.id)
      continue
    }
    try {
      const updated = await renderWeeklyCampaignPost({
        batchId,
        campaignId: campaign.id,
        postId: next.id,
      })
      const remaining = updated.campaigns.reduce((sum, c) => {
        if (c.status === "approved" || c.status === "rejected") return sum
        return sum + pendingGraphicsCount(c)
      }, 0)
      return {
        batch: updated,
        rendered: true,
        remaining,
        campaignId: campaign.id,
      }
    } catch (err) {
      const after = (await getWeeklyCampaignBatch(batchId)) || batch
      const remaining = after.campaigns.reduce((sum, c) => {
        if (c.status === "approved" || c.status === "rejected") return sum
        return sum + pendingGraphicsCount(c)
      }, 0)
      return {
        batch: after,
        rendered: false,
        remaining,
        campaignId: campaign.id,
        failed: true,
        error: sanitizeCampaignError(err, "Graphic generation failed"),
      }
    }
  }

  await saveWeeklyCampaignBatch(batch)
  return { batch, rendered: false, remaining: 0 }
}

export async function queueCampaignImageRedo(opts: {
  batchId: string
  campaignId: string
}): Promise<{ batch: WeeklyCampaignBatch; queued: number }> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = batch.campaigns.find((item) => item.id === opts.campaignId)
  if (!campaign) throw new Error("Campaign not found")
  if (campaign.status === "approved" || campaign.status === "rejected") {
    throw new Error("This article can no longer be changed")
  }
  clearStaleGenerationLock(batch)
  const liveId = batch.generationLock?.postId
  const queued = markCampaignPostsForRedo(campaign, { skipPostId: liveId || undefined })
  await saveWeeklyCampaignBatch(batch)
  return { batch, queued }
}

export async function prepareBatchForManualRetry(batchId: string): Promise<{
  batch: WeeklyCampaignBatch
  queued: number
  busy: boolean
}> {
  const batch = await getWeeklyCampaignBatch(batchId)
  if (!batch) throw new Error("Campaign batch not found")
  clearStaleGenerationLock(batch)
  const liveLockId = batch.generationLock?.postId || null
  let queued = 0
  for (const campaign of batch.campaigns) {
    if (campaign.status === "approved" || campaign.status === "rejected") continue
    for (const post of campaign.posts) {
      if (post.status === "ready" && post.imageUrl) continue
      if (liveLockId && post.id === liveLockId && post.status === "rendering") continue
      post.status = "planned"
      post.renderAttempts = 0
      post.error = undefined
      post.failureReason = undefined
      queued += 1
    }
  }
  await saveWeeklyCampaignBatch(batch)
  return { batch, queued, busy: Boolean(batch.generationLock) }
}

export async function retryCampaignPost(opts: {
  batchId: string
  campaignId: string
  postId: string
  revisionInstructions?: string
  forceProviderFailure?: boolean
}): Promise<{ batch: WeeklyCampaignBatch; queued: boolean; already?: boolean }> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = batch.campaigns.find((item) => item.id === opts.campaignId)
  const post = campaign?.posts.find((item) => item.id === opts.postId)
  if (!campaign || !post) throw new Error("Post not found")
  if (campaign.status === "approved" || campaign.status === "rejected") {
    throw new Error("This campaign was already decided")
  }

  clearStaleGenerationLock(batch)
  const lock = batch.generationLock
  if (lock && lock.postId === opts.postId && post.status === "rendering") {
    const age = Date.now() - Date.parse(lock.startedAt)
    if (Number.isFinite(age) && age < GENERATION_LOCK_STALE_MS) {
      return { batch, queued: false, already: true }
    }
    batch.generationLock = null
  }

  post.status = "planned"
  post.renderAttempts = 0
  post.error = undefined
  post.failureReason = undefined
  if (opts.revisionInstructions?.trim()) {
    post.revisionInstructions = opts.revisionInstructions.trim()
  }
  await saveWeeklyCampaignBatch(batch)
  return { batch, queued: true, already: false }
}
