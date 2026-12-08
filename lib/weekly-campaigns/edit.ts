import "server-only"

import { z } from "zod"
import { researchModel } from "@/lib/graphic-studio/constants"
import { articleGoalLines, SHARED_GRAPHIC_PLACE_RULE } from "@/lib/weekly-campaigns/agency-voice"
import { normalizeMessageFormat } from "@/lib/weekly-campaigns/draft-normalize"
import { defaultCreativeBrief } from "@/lib/weekly-campaigns/creative-brief"
import { CONCISE_MESSAGING_TARGETS } from "@/lib/weekly-campaigns/creative-brief"
import { buildCampaignDateContext } from "@/lib/weekly-campaigns/date-context"
import { rebrandCampaignGraphic } from "@/lib/weekly-campaigns/generate-graphic"
import { ensureCampaignCaptionHashtags } from "@/lib/weekly-campaigns/social-hashtags"
import {
  getWeeklyCampaignBatch,
  saveWeeklyCampaignBatch,
} from "@/lib/weekly-campaigns/store"
import {
  MAX_CAMPAIGN_POSTS,
  type CampaignCreativeBrief,
  type CampaignEditOp,
  type CampaignLogoPlacement,
  type CampaignLogoSize,
  type WeeklyCampaign,
  type WeeklyCampaignBatch,
  type WeeklyCampaignPost,
} from "@/lib/weekly-campaigns/types"

function isLogoPlacement(v: unknown): v is CampaignLogoPlacement {
  return v === "bottom-left" || v === "bottom-right" || v === "auto"
}

function isLogoSize(v: unknown): v is CampaignLogoSize {
  return v === "small" || v === "medium" || v === "large"
}

const messageFormatSchema = z.preprocess(
  (value) => normalizeMessageFormat(value),
  z.enum(["paragraph", "callout", "bullets"])
)

const visualDetailsSchema = z.preprocess((value) => {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean)
  }
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (!trimmed) return []
    return trimmed
      .split(/\n|;|\|/)
      .map((part) => part.replace(/^[-•*\d.)\s]+/, "").trim())
      .filter(Boolean)
  }
  return []
}, z.array(z.string()).default([]))

const postDraftSchema = z.object({
  topic: z.string().min(1),
  headline: z.string().min(1).max(80),
  message: z.string().min(1).max(280),
  messageFormat: messageFormatSchema.default("paragraph"),
  visualConcept: z.string().min(1),
  importantVisualDetails: visualDetailsSchema,
  caption: z.string().min(1),
})

const expandSchema = z.object({
  posts: z.array(postDraftSchema).min(1).max(8),
})

const replaceSchema = z.object({
  post: postDraftSchema,
})

const nlOpsSchema = z.object({
  ops: z.array(z.record(z.string(), z.unknown())).min(1).max(20),
  summary: z.string().optional(),
})

function id(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

function refreshCampaignStatus(batch: WeeklyCampaignBatch, campaignId: string): void {
  const campaign = batch.campaigns.find((c) => c.id === campaignId)
  if (!campaign) return
  if (campaign.status === "approved" || campaign.status === "rejected" || campaign.status === "saved") return
  if (campaign.posts.length === 0) {
    if (campaign.status !== "saved") campaign.status = "pending_graphics"
    return
  }
  const allReady = campaign.posts.every((p) => p.status === "ready" && p.imageUrl)
  if (allReady) campaign.status = "ready"
  else campaign.status = "pending_graphics"
}

function assertEditable(batch: WeeklyCampaignBatch, campaignId: string) {
  const campaign = batch.campaigns.find((c) => c.id === campaignId)
  if (!campaign) throw new Error("Campaign not found")
  if (campaign.status === "approved" || campaign.status === "rejected") {
    throw new Error("This campaign was already decided")
  }
  return campaign
}

function plannedPostFromDraft(
  p: z.infer<typeof postDraftSchema>,
  logoPlacement: CampaignLogoPlacement = "auto",
  logoSize: CampaignLogoSize = "medium"
): WeeklyCampaignPost {
  return {
    id: id("post"),
    topic: p.topic.trim(),
    headline: p.headline.trim(),
    message: p.message.trim(),
    messageFormat: p.messageFormat,
    visualConcept: p.visualConcept.trim(),
    importantVisualDetails: p.importantVisualDetails.map((d) => d.trim()).filter(Boolean),
    caption: ensureCampaignCaptionHashtags(p.caption.trim()),
    imageUrl: null,
    status: "planned",
    logoPlacement,
    logoSize,
    renderAttempts: 0,
  }
}

const CONCISE_RULES = `On-graphic messages (flexible): headline ${CONCISE_MESSAGING_TARGETS.headlineWords}; supporting ${CONCISE_MESSAGING_TARGETS.supportingWords}; combined ${CONCISE_MESSAGING_TARGETS.totalWords}. Soft cap ~${CONCISE_MESSAGING_TARGETS.hardMaxMessageWords} words. ${CONCISE_MESSAGING_TARGETS.guidance} Do not copy the opening or the sentence shape of the posts already in the campaign. Write it the way that department would post it.`

export async function updateCampaignEditorNotes(opts: {
  batchId: string
  campaignId: string
  editorNotes: string
}): Promise<WeeklyCampaignBatch> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = assertEditable(batch, opts.campaignId)
  campaign.editorNotes = opts.editorNotes.trim()
  await saveWeeklyCampaignBatch(batch)
  return batch
}

export async function selectCampaignForGraphics(opts: {
  batchId: string
  campaignId: string
}): Promise<WeeklyCampaignBatch> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  assertEditable(batch, opts.campaignId)
  batch.selectedCampaignId = opts.campaignId
  await saveWeeklyCampaignBatch(batch)
  return batch
}

export async function deleteCampaignPost(opts: {
  batchId: string
  campaignId: string
  postId: string
}): Promise<WeeklyCampaignBatch> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = assertEditable(batch, opts.campaignId)
  const idx = campaign.posts.findIndex((p) => p.id === opts.postId)
  if (idx < 0) throw new Error("Post not found")
  if (campaign.posts.length <= 1) {
    throw new Error("Keep at least one post, or reject the whole campaign")
  }
  const [removed] = campaign.posts.splice(idx, 1)
  campaign.deletedPostsDraft = [removed, ...(campaign.deletedPostsDraft || [])].slice(0, 5)
  refreshCampaignStatus(batch, campaign.id)
  await saveWeeklyCampaignBatch(batch)
  return batch
}

export async function undoDeleteCampaignPost(opts: {
  batchId: string
  campaignId: string
}): Promise<WeeklyCampaignBatch> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = assertEditable(batch, opts.campaignId)
  const draft = campaign.deletedPostsDraft || []
  if (draft.length === 0) throw new Error("Nothing to undo")
  if (campaign.posts.length >= MAX_CAMPAIGN_POSTS) {
    throw new Error(`Campaign already has the maximum number of posts (${MAX_CAMPAIGN_POSTS})`)
  }
  const [restored, ...rest] = draft
  campaign.deletedPostsDraft = rest
  campaign.posts = [restored, ...campaign.posts]
  refreshCampaignStatus(batch, campaign.id)
  await saveWeeklyCampaignBatch(batch)
  return batch
}

/**
 * Generate additional posts from admin notes and append them to the campaign
 * without replacing existing posts.
 */
export async function expandCampaignFromNotes(opts: {
  batchId: string
  campaignId: string
  editorNotes?: string
  count?: number
}): Promise<WeeklyCampaignBatch> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = assertEditable(batch, opts.campaignId)

  const notes = (opts.editorNotes ?? campaign.editorNotes ?? "").trim()
  if (!notes) {
    throw new Error("Add notes describing the extra posts you want (topics a, b, c…)")
  }

  campaign.editorNotes = notes

  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set")

  const { default: OpenAI } = await import("openai")
  const openai = new OpenAI({ apiKey })

  const existingTopics = campaign.posts.map((p) => `- ${p.headline}: ${p.topic}`).join("\n")
  const brief = campaign.creativeBrief

  const dateCtx = buildCampaignDateContext({
    weekLabel: batch.weekLabel,
    createdAt: batch.createdAt,
  })

  const system = `You are SaferU's weekly public-safety content strategist.
An admin already has a campaign with posts. They want ADDITIONAL posts only — do not rewrite or replace existing ones.
Write as that department, and every new headline and on-graphic message must serve the goal of this article.
${SHARED_GRAPHIC_PLACE_RULE}
${CONCISE_RULES}
Captions: Facebook/Instagram ready for a PD/FD.
Visual concepts must teach the lesson and follow the campaign creative brief (holiday/seasonal cues when relevant).
No fake statistics or invented agency names.
No third-party commercial logos/brand marks (Amazon/UPS/FedEx/etc.); SaferU logo is AI-embedded from the official logo reference.
${dateCtx.promptBlock}
Return JSON only.`

  const user = `${articleGoalLines(campaign)}
Theme: ${campaign.theme}
Summary: ${campaign.summary}
Why this week: ${campaign.whyThisWeek}
Creative brief: ${JSON.stringify(brief || {})}
Date context: ${dateCtx.promptBlock}

Existing posts (do NOT duplicate these topics):
${existingTopics}

Admin notes — create additional posts covering these requests:
${notes}

Return JSON: { "posts": [ exactly ${Math.min(8, Math.max(1, opts.count || 1))} new safety posts ] }
Each post fields: topic, headline, message, messageFormat ("paragraph"|"callout"|"bullets"), visualConcept, importantVisualDetails (array of strings), caption.`

  const completion = await openai.chat.completions.create({
    model: researchModel(),
    temperature: 0.4,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  })
  const raw = completion.choices[0]?.message?.content?.trim()
  if (!raw) throw new Error("Expand planner returned empty response")
  const parsed = expandSchema.safeParse(JSON.parse(raw))
  if (!parsed.success) {
    throw new Error(`Expand planner invalid JSON: ${parsed.error.message}`)
  }

  const room = Math.max(0, MAX_CAMPAIGN_POSTS - campaign.posts.length)
  if (room === 0) {
    throw new Error(`This campaign already has the maximum number of posts (${MAX_CAMPAIGN_POSTS})`)
  }

  const placement = campaign.defaultLogoPlacement || "auto"
  const logoSize = campaign.defaultLogoSize || "medium"
  const wanted = Math.min(room, Math.max(1, opts.count || room))
  const additions = parsed.data.posts
    .slice(0, wanted)
    .map((p) => plannedPostFromDraft(p, placement, logoSize))

  campaign.posts = [...additions, ...campaign.posts]
  if (campaign.status !== "saved") campaign.status = "pending_graphics"
  await saveWeeklyCampaignBatch(batch)
  return batch
}

/**
 * Replace a single post's copy/visual plan (AI), clearing its graphic for re-render.
 */
export async function replaceCampaignPost(opts: {
  batchId: string
  campaignId: string
  postId: string
  instructions?: string
  keepTopic?: boolean
}): Promise<WeeklyCampaignBatch> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = assertEditable(batch, opts.campaignId)
  const post = campaign.posts.find((p) => p.id === opts.postId)
  if (!post) throw new Error("Post not found")

  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set")

  const { default: OpenAI } = await import("openai")
  const openai = new OpenAI({ apiKey })

  const dateCtx = buildCampaignDateContext({
    weekLabel: batch.weekLabel,
    createdAt: batch.createdAt,
  })

  const system = `You are SaferU's weekly public-safety content strategist.
Replace ONE campaign post with a better version. Follow the campaign creative brief (holiday/seasonal visuals when relevant).
The new headline and on-graphic message must serve the goal of this article, in that department's voice.
${SHARED_GRAPHIC_PLACE_RULE}
${CONCISE_RULES}
No third-party commercial logos/brand marks; SaferU logo is AI-embedded from the official logo reference.
${dateCtx.promptBlock}
Return JSON only: { "post": { ...fields } }.`

  const user = `${articleGoalLines(campaign)}
Theme: ${campaign.theme}
Why this week: ${campaign.whyThisWeek}
Creative brief: ${JSON.stringify(campaign.creativeBrief || {})}
Date context: ${dateCtx.promptBlock}

Current post:
- topic: ${post.topic}
- headline: ${post.headline}
- message: ${post.message}
- visualConcept: ${post.visualConcept}

${opts.keepTopic ? "Keep the same topic focus." : "You may refine the topic if needed."}
Admin replacement instructions: ${opts.instructions?.trim() || "(improve clarity, timeliness, and visual teaching)"}

Return one replacement post with fields: topic, headline, message, messageFormat, visualConcept, importantVisualDetails (array), caption.`

  const completion = await openai.chat.completions.create({
    model: researchModel(),
    temperature: 0.4,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  })
  const raw = completion.choices[0]?.message?.content?.trim()
  if (!raw) throw new Error("Replace planner returned empty response")
  const parsed = replaceSchema.safeParse(JSON.parse(raw))
  if (!parsed.success) {
    throw new Error(`Replace planner invalid JSON: ${parsed.error.message}`)
  }

  const next = parsed.data.post
  if (post.imageUrl) {
    post.imageVersions = [
      {
        imageUrl: post.imageUrl,
        unbrandedImageUrl: post.unbrandedImageUrl,
        logoPlacement: post.logoPlacement || "bottom-right",
        createdAt: new Date().toISOString(),
        note: "before-replace",
      },
      ...(post.imageVersions || []),
    ].slice(0, 5)
  }
  post.topic = opts.keepTopic ? post.topic : next.topic.trim()
  post.headline = next.headline.trim()
  post.message = next.message.trim()
  post.messageFormat = next.messageFormat
  post.visualConcept = next.visualConcept.trim()
  post.importantVisualDetails = next.importantVisualDetails.map((d) => d.trim()).filter(Boolean)
  post.caption = ensureCampaignCaptionHashtags(next.caption.trim())
  post.imageUrl = null
  post.unbrandedImageUrl = null
  post.logoComposited = false
  post.graphicStale = false
  post.status = "planned"
  post.error = undefined
  post.failureReason = undefined
  if (campaign.status !== "saved") campaign.status = "pending_graphics"
  await saveWeeklyCampaignBatch(batch)
  return batch
}

export async function addCampaignPosts(opts: {
  batchId: string
  campaignId: string
  mode: "suggest" | "topics" | "custom"
  topics?: string[]
  customPosts?: Array<{
    topic: string
    headline: string
    message: string
    messageFormat?: "paragraph" | "callout" | "bullets"
    visualConcept: string
    importantVisualDetails?: string[]
    caption: string
  }>
  count?: number
  instructions?: string
}): Promise<WeeklyCampaignBatch> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = assertEditable(batch, opts.campaignId)
  const room = Math.max(0, MAX_CAMPAIGN_POSTS - campaign.posts.length)
  if (room === 0) {
    throw new Error(`Campaign already has the maximum number of posts (${MAX_CAMPAIGN_POSTS})`)
  }

  const placement = campaign.defaultLogoPlacement || "auto"
  const logoSize = campaign.defaultLogoSize || "medium"

  if (opts.mode === "custom" && opts.customPosts?.length) {
    const additions = opts.customPosts.slice(0, room).map((p) =>
      plannedPostFromDraft(
        {
          topic: p.topic,
          headline: p.headline,
          message: p.message,
          messageFormat: p.messageFormat || "paragraph",
          visualConcept: p.visualConcept,
          importantVisualDetails: p.importantVisualDetails || [],
          caption: p.caption,
        },
        placement,
        logoSize
      )
    )
    campaign.posts = [...additions, ...campaign.posts]
    if (campaign.status !== "saved") campaign.status = "pending_graphics"
    await saveWeeklyCampaignBatch(batch)
    return batch
  }

  const count = Math.min(Math.max(1, opts.count || opts.topics?.length || 1), room)
  const direction = opts.instructions?.trim()
  const topicHint =
    opts.mode === "topics" && opts.topics?.length
      ? `Create posts for these topics:\n${opts.topics.map((t) => `- ${t}`).join("\n")}${
          direction ? `\nEditor direction:\n${direction}` : ""
        }`
      : direction
        ? `Add exactly ${count} new safety posts for this campaign.\nEditor direction:\n${direction}\nEach post must teach one specific safety action residents can use.`
        : `Suggest ${count} additional timely safety posts that fit this campaign. Each must teach one specific safety action.`

  // Reuse expand planner with synthetic notes
  return expandCampaignFromNotes({
    batchId: opts.batchId,
    campaignId: opts.campaignId,
    editorNotes: topicHint,
    count,
  })
}

export async function setCampaignLogoPlacement(opts: {
  batchId: string
  campaignId: string
  postId?: string
  placement?: CampaignLogoPlacement
  size?: CampaignLogoSize
  /** When true and unbranded base exists, re-composite without AI regen. */
  recompose?: boolean
}): Promise<WeeklyCampaignBatch> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = assertEditable(batch, opts.campaignId)
  if (opts.placement !== undefined && !isLogoPlacement(opts.placement)) {
    throw new Error("placement must be auto|bottom-left|bottom-right")
  }
  if (opts.size !== undefined && !isLogoSize(opts.size)) {
    throw new Error("size must be small|medium|large")
  }
  if (opts.placement === undefined && opts.size === undefined) {
    throw new Error("placement or size required")
  }

  const applyToPost = async (post: WeeklyCampaignPost) => {
    if (opts.placement) post.logoPlacement = opts.placement
    if (opts.size) post.logoSize = opts.size

    if (opts.recompose === false) return { recomposed: false, skipped: false as const }

    if (!post.unbrandedImageUrl) {
      // Safe skip — never stamp a second logo onto an already-branded image.
      return { recomposed: false, skipped: true as const }
    }
    if (post.status !== "ready") {
      return { recomposed: false, skipped: true as const }
    }

    const placement = post.logoPlacement || campaign.defaultLogoPlacement || "auto"
    const size = post.logoSize || campaign.defaultLogoSize || "medium"
    const rebranded = await rebrandCampaignGraphic({
      unbrandedImageUrl: post.unbrandedImageUrl,
      logoPlacement: placement,
      logoSize: size,
      storageId: `${campaign.id}-${post.id}`,
    })
    if (!rebranded.ok) {
      throw new Error(rebranded.detail)
    }
    if (post.imageUrl) {
      post.imageVersions = [
        {
          imageUrl: post.imageUrl,
          unbrandedImageUrl: post.unbrandedImageUrl,
          logoPlacement: post.logoPlacement || "bottom-right",
          logoSize: post.logoSize || "medium",
          createdAt: new Date().toISOString(),
          note: "before-logo-update",
        },
        ...(post.imageVersions || []),
      ].slice(0, 5)
    }
    post.imageUrl = rebranded.brandedImageUrl
    post.logoPlacementResolved = rebranded.logoPlacementResolved
    post.logoSize = rebranded.logoSize
    post.logoComposited = true
    post.logoSource = rebranded.logoSource
    return { recomposed: true, skipped: false as const }
  }

  if (!opts.postId) {
    if (opts.placement) campaign.defaultLogoPlacement = opts.placement
    if (opts.size) campaign.defaultLogoSize = opts.size
    for (const p of campaign.posts) {
      if (opts.placement) p.logoPlacement = opts.placement
      if (opts.size) p.logoSize = opts.size
    }
  } else {
    const post = campaign.posts.find((p) => p.id === opts.postId)
    if (!post) throw new Error("Post not found")
    await applyToPost(post)
  }

  await saveWeeklyCampaignBatch(batch)
  return batch
}

/**
 * Batch-apply logo size/placement to all draft posts with an unbranded base.
 * Skips published campaigns, posts without unbrandedImageUrl, and non-ready posts.
 */
export async function batchUpdateCampaignLogoSizes(opts: {
  batchId: string
  campaignId: string
  size?: CampaignLogoSize
  placement?: CampaignLogoPlacement
}): Promise<{
  batch: WeeklyCampaignBatch
  updated: number
  skipped: number
  skippedReasons: string[]
}> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = assertEditable(batch, opts.campaignId)
  if (opts.size && !isLogoSize(opts.size)) {
    throw new Error("size must be small|medium|large")
  }
  if (opts.placement && !isLogoPlacement(opts.placement)) {
    throw new Error("placement must be auto|bottom-left|bottom-right")
  }

  const size = opts.size || "medium"
  const placement = opts.placement || campaign.defaultLogoPlacement || "auto"
  campaign.defaultLogoSize = size
  if (opts.placement) campaign.defaultLogoPlacement = opts.placement

  let updated = 0
  let skipped = 0
  const skippedReasons: string[] = []

  for (const post of campaign.posts) {
    post.logoSize = size
    post.logoPlacement = placement
    if (!post.unbrandedImageUrl) {
      skipped += 1
      skippedReasons.push(`${post.id}: no unbranded base (skip to avoid duplicate logos)`)
      continue
    }
    if (post.status !== "ready") {
      skipped += 1
      skippedReasons.push(`${post.id}: status ${post.status}`)
      continue
    }
    const rebranded = await rebrandCampaignGraphic({
      unbrandedImageUrl: post.unbrandedImageUrl,
      logoPlacement: placement,
      logoSize: size,
      storageId: `${campaign.id}-${post.id}-batch`,
    })
    if (!rebranded.ok) {
      skipped += 1
      skippedReasons.push(`${post.id}: ${rebranded.detail}`)
      continue
    }
    if (post.imageUrl) {
      post.imageVersions = [
        {
          imageUrl: post.imageUrl,
          unbrandedImageUrl: post.unbrandedImageUrl,
          logoPlacement: post.logoPlacement || "bottom-right",
          logoSize: post.logoSize || "medium",
          createdAt: new Date().toISOString(),
          note: "before-batch-logo",
        },
        ...(post.imageVersions || []),
      ].slice(0, 5)
    }
    post.imageUrl = rebranded.brandedImageUrl
    post.logoPlacementResolved = rebranded.logoPlacementResolved
    post.logoSize = rebranded.logoSize
    post.logoComposited = true
    post.logoSource = rebranded.logoSource
    updated += 1
  }

  await saveWeeklyCampaignBatch(batch)
  return { batch, updated, skipped, skippedReasons }
}

export async function reorderCampaignPosts(opts: {
  batchId: string
  campaignId: string
  postIds: string[]
}): Promise<WeeklyCampaignBatch> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = assertEditable(batch, opts.campaignId)
  if (opts.postIds.length !== campaign.posts.length) {
    throw new Error("postIds must include every post exactly once")
  }
  const map = new Map(campaign.posts.map((p) => [p.id, p]))
  const next: WeeklyCampaignPost[] = []
  for (const pid of opts.postIds) {
    const p = map.get(pid)
    if (!p) throw new Error(`Unknown post id: ${pid}`)
    next.push(p)
    map.delete(pid)
  }
  if (map.size > 0) throw new Error("postIds must include every post exactly once")
  campaign.posts = next
  await saveWeeklyCampaignBatch(batch)
  return batch
}

export async function duplicateCampaignPost(opts: {
  batchId: string
  campaignId: string
  postId: string
}): Promise<WeeklyCampaignBatch> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = assertEditable(batch, opts.campaignId)
  if (campaign.posts.length >= MAX_CAMPAIGN_POSTS) {
    throw new Error(`Campaign already has the maximum number of posts (${MAX_CAMPAIGN_POSTS})`)
  }
  const post = campaign.posts.find((p) => p.id === opts.postId)
  if (!post) throw new Error("Post not found")
  const copy: WeeklyCampaignPost = {
    ...post,
    id: id("post"),
    imageUrl: null,
    unbrandedImageUrl: null,
    imageVersions: undefined,
    status: "planned",
    logoComposited: false,
    error: undefined,
    failureReason: undefined,
    renderAttempts: 0,
    renderToken: undefined,
    graphicStale: false,
  }
  const idx = campaign.posts.findIndex((p) => p.id === opts.postId)
  campaign.posts.splice(idx + 1, 0, copy)
  if (campaign.status !== "saved") campaign.status = "pending_graphics"
  await saveWeeklyCampaignBatch(batch)
  return batch
}

/**
 * Copy an approved/rejected (or any) campaign into a new open batch so admins
 * can keep editing without mutating the published article.
 */
export async function duplicateCampaignAsEditableDraft(opts: {
  batchId: string
  campaignId: string
}): Promise<WeeklyCampaignBatch> {
  const source = await getWeeklyCampaignBatch(opts.batchId)
  if (!source) throw new Error("Campaign batch not found")
  const campaign = source.campaigns.find((c) => c.id === opts.campaignId)
  if (!campaign) throw new Error("Campaign not found")

  const now = new Date().toISOString()
  const newCampaignId = id("camp")
  const posts: WeeklyCampaignPost[] = campaign.posts.map((p) => ({
    ...structuredClone(p),
    id: id("post"),
    pendingReplacement: null,
    pendingGraphicPreview: null,
  }))
  const allReady = posts.every((p) => p.status === "ready" && Boolean(p.imageUrl))
  const draft = {
    ...structuredClone(campaign),
    id: newCampaignId,
    title: campaign.title.replace(/\s*\(editable draft\)\s*$/i, "").trim() + " (editable draft)",
    status: (allReady ? "ready" : "pending_graphics") as WeeklyCampaign["status"],
    publishedArticleId: undefined,
    decidedAt: undefined,
    deletedPostsDraft: [],
    pendingPostProposals: null,
    posts,
  }
  const batch: WeeklyCampaignBatch = {
    id: id("week"),
    weekLabel: `${source.weekLabel} · editable draft`,
    createdAt: now,
    updatedAt: now,
    status: "open",
    campaigns: [draft],
    selectedCampaignId: newCampaignId,
  }
  await saveWeeklyCampaignBatch(batch)
  return batch
}

function applyStructuredOps(
  batch: WeeklyCampaignBatch,
  campaignId: string,
  ops: CampaignEditOp[]
): void {
  const campaign = assertEditable(batch, campaignId)
  for (const op of ops) {
    switch (op.op) {
      case "update_post_copy": {
        const post = campaign.posts.find((p) => p.id === op.postId)
        if (!post) throw new Error(`Post not found: ${op.postId}`)
        const graphicTextChanged =
          op.headline !== undefined ||
          op.message !== undefined ||
          op.visualConcept !== undefined ||
          Boolean(op.importantVisualDetails)
        if (op.headline !== undefined) post.headline = op.headline.trim()
        if (op.message !== undefined) post.message = op.message.trim()
        if (op.caption !== undefined) {
          post.caption = ensureCampaignCaptionHashtags(op.caption.trim())
        }
        if (op.visualConcept !== undefined) post.visualConcept = op.visualConcept.trim()
        if (op.importantVisualDetails) {
          post.importantVisualDetails = op.importantVisualDetails.map((d) => d.trim()).filter(Boolean)
        }
        // Caption-only edits must NOT mark graphic stale / trigger regen.
        if (graphicTextChanged && post.imageUrl) post.graphicStale = true
        break
      }
      case "update_post_caption": {
        const post = campaign.posts.find((p) => p.id === op.postId)
        if (!post) throw new Error(`Post not found: ${op.postId}`)
        post.caption = ensureCampaignCaptionHashtags(op.caption.trim())
        break
      }
      case "set_logo_placement": {
        if (op.postId) {
          const post = campaign.posts.find((p) => p.id === op.postId)
          if (!post) throw new Error(`Post not found: ${op.postId}`)
          post.logoPlacement = op.placement
        } else {
          campaign.defaultLogoPlacement = op.placement
          for (const p of campaign.posts) p.logoPlacement = op.placement
        }
        break
      }
      case "set_logo_size": {
        if (op.postId) {
          const post = campaign.posts.find((p) => p.id === op.postId)
          if (!post) throw new Error(`Post not found: ${op.postId}`)
          post.logoSize = op.size
        } else {
          campaign.defaultLogoSize = op.size
          for (const p of campaign.posts) p.logoSize = op.size
        }
        break
      }
      case "delete_post": {
        if (campaign.posts.length <= 1) {
          throw new Error("Keep at least one post")
        }
        const idx = campaign.posts.findIndex((p) => p.id === op.postId)
        if (idx < 0) throw new Error(`Post not found: ${op.postId}`)
        const [removed] = campaign.posts.splice(idx, 1)
        campaign.deletedPostsDraft = [removed, ...(campaign.deletedPostsDraft || [])].slice(0, 5)
        break
      }
      case "reorder_posts": {
        const map = new Map(campaign.posts.map((p) => [p.id, p]))
        const next: WeeklyCampaignPost[] = []
        for (const pid of op.postIds) {
          const p = map.get(pid)
          if (!p) throw new Error(`Unknown post id: ${pid}`)
          next.push(p)
          map.delete(pid)
        }
        if (map.size > 0) throw new Error("reorder_posts must include every post")
        campaign.posts = next
        break
      }
      case "mark_graphic_stale": {
        const post = campaign.posts.find((p) => p.id === op.postId)
        if (!post) throw new Error(`Post not found: ${op.postId}`)
        post.graphicStale = true
        break
      }
      case "set_revision_instructions": {
        const post = campaign.posts.find((p) => p.id === op.postId)
        if (!post) throw new Error(`Post not found: ${op.postId}`)
        post.revisionInstructions = op.instructions.trim()
        break
      }
      case "update_creative_brief": {
        const base =
          campaign.creativeBrief ||
          defaultCreativeBrief({
            theme: campaign.theme,
            title: campaign.title,
            whyThisWeek: campaign.whyThisWeek,
            summary: campaign.summary,
            weekLabel: batch.weekLabel,
            createdAt: batch.createdAt,
          })
        campaign.creativeBrief = { ...base, ...op.patch, theme: base.theme } as CampaignCreativeBrief
        for (const p of campaign.posts) {
          if (p.imageUrl) p.graphicStale = true
        }
        break
      }
      default:
        break
    }
  }
  refreshCampaignStatus(batch, campaign.id)
}

export async function applyCampaignEditOps(opts: {
  batchId: string
  campaignId: string
  ops: CampaignEditOp[]
}): Promise<WeeklyCampaignBatch> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  applyStructuredOps(batch, opts.campaignId, opts.ops)
  await saveWeeklyCampaignBatch(batch)
  return batch
}

/**
 * Natural-language campaign editor → structured ops → apply.
 */
export async function editCampaignWithNaturalLanguage(opts: {
  batchId: string
  campaignId: string
  instruction: string
}): Promise<{ batch: WeeklyCampaignBatch; summary?: string; ops: CampaignEditOp[] }> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = assertEditable(batch, opts.campaignId)
  const instruction = opts.instruction.trim()
  if (!instruction) throw new Error("Instruction required")

  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set")

  const { default: OpenAI } = await import("openai")
  const openai = new OpenAI({ apiKey })

  const postDigest = campaign.posts.map((p) => ({
    id: p.id,
    topic: p.topic,
    headline: p.headline,
    message: p.message,
    status: p.status,
    logoPlacement: p.logoPlacement || "bottom-right",
  }))

  const dateCtx = buildCampaignDateContext({
    weekLabel: batch.weekLabel,
    createdAt: batch.createdAt,
  })

  const system = `You convert admin natural-language campaign edit requests into structured JSON ops.
Allowed ops only:
- update_post_copy { op, postId, headline?, message?, caption?, visualConcept?, importantVisualDetails? }
- set_logo_placement { op, postId?, placement: "bottom-left"|"bottom-right" }
- delete_post { op, postId }
- reorder_posts { op, postIds: string[] }
- mark_graphic_stale { op, postId }
- set_revision_instructions { op, postId, instructions }
- update_creative_brief { op, patch: partial creative brief fields }

Rules:
- Use exact post ids from the digest.
- Prefer minimal ops.
- Keep on-graphic copy concise (${CONCISE_MESSAGING_TARGETS.totalWords}).
- Do not invent post ids.
- When updating creative brief / visuals for holidays, honor DATE CONTEXT (correct upcoming year; avoid stale years; prefer omitting year numerals unless useful).
- No third-party commercial branding in copy/visuals.
${dateCtx.promptBlock}
Return JSON: { "ops": [...], "summary": "short admin-facing summary" }`

  const user = `${articleGoalLines(campaign)}
Posts: ${JSON.stringify(postDigest)}
Creative brief: ${JSON.stringify(campaign.creativeBrief || {})}
Date context: ${dateCtx.promptBlock}

Admin instruction:
${instruction}`

  const completion = await openai.chat.completions.create({
    model: researchModel(),
    temperature: 0.2,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  })
  const raw = completion.choices[0]?.message?.content?.trim()
  if (!raw) throw new Error("NL editor returned empty response")
  const parsed = nlOpsSchema.safeParse(JSON.parse(raw))
  if (!parsed.success) {
    throw new Error(`NL editor invalid JSON: ${parsed.error.message}`)
  }

  const ops = parsed.data.ops as unknown as CampaignEditOp[]
  // Basic shape filter
  const allowed = new Set([
    "update_post_copy",
    "update_post_caption",
    "set_logo_placement",
    "set_logo_size",
    "delete_post",
    "reorder_posts",
    "mark_graphic_stale",
    "set_revision_instructions",
    "update_creative_brief",
  ])
  const cleanOps = ops.filter((o) => o && typeof o === "object" && allowed.has((o as CampaignEditOp).op))
  if (cleanOps.length === 0) {
    throw new Error("NL editor produced no applicable ops")
  }

  applyStructuredOps(batch, campaign.id, cleanOps)
  await saveWeeklyCampaignBatch(batch)
  return { batch, summary: parsed.data.summary, ops: cleanOps }
}

/**
 * Manual / AI rewrite of message fields. Caption-only never marks graphic stale.
 */
export async function updateCampaignPostMessage(opts: {
  batchId: string
  campaignId: string
  postId: string
  headline?: string
  message?: string
  caption?: string
  /** When true, use AI rewrite with instructions instead of raw fields. */
  rewrite?: boolean
  instructions?: string
  /** Which fields to rewrite when using AI. */
  fields?: Array<"headline" | "message" | "caption">
}): Promise<WeeklyCampaignBatch> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = assertEditable(batch, opts.campaignId)
  const post = campaign.posts.find((p) => p.id === opts.postId)
  if (!post) throw new Error("Post not found")

  if (!opts.rewrite) {
    const graphicTextChanged =
      opts.headline !== undefined || opts.message !== undefined
    if (opts.headline !== undefined) post.headline = opts.headline.trim()
    if (opts.message !== undefined) post.message = opts.message.trim()
    if (opts.caption !== undefined) {
      post.caption = ensureCampaignCaptionHashtags(opts.caption.trim())
    }
    if (graphicTextChanged && post.imageUrl) post.graphicStale = true
    await saveWeeklyCampaignBatch(batch)
    return batch
  }

  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set")
  const { default: OpenAI } = await import("openai")
  const openai = new OpenAI({ apiKey })
  const dateCtx = buildCampaignDateContext({
    weekLabel: batch.weekLabel,
    createdAt: batch.createdAt,
  })
  const fields = opts.fields?.length
    ? opts.fields
    : (["headline", "message", "caption"] as const)
  const system = `You rewrite campaign post copy with OpenAI so it sounds like the department wrote it — not SaferU advertising.
${CONCISE_RULES}
The headline and the words on the graphic must serve the goal of this article.
When rewriting caption, end with exactly #SaferU and #SaferNeighborhoodsTogether and no other hashtags.
Only return the requested fields. Preserve that goal unless instructed otherwise.
${dateCtx.promptBlock}
Return JSON only.`
  const user = `${articleGoalLines(campaign)}
Current headline: ${post.headline}
Current message: ${post.message}
Current caption: ${post.caption}
Fields to rewrite: ${fields.join(", ")}
Instructions: ${opts.instructions?.trim() || "Improve clarity and educational value"}
Return JSON with only those fields.`

  const completion = await openai.chat.completions.create({
    model: researchModel(),
    temperature: fields.length === 1 && fields[0] === "caption" ? 0.75 : 0.4,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  })
  const raw = completion.choices[0]?.message?.content?.trim()
  if (!raw) throw new Error("Rewrite returned empty response")
  const parsed = JSON.parse(raw) as Record<string, string>
  let graphicTextChanged = false
  if (fields.includes("headline") && parsed.headline) {
    post.headline = String(parsed.headline).trim()
    graphicTextChanged = true
  }
  if (fields.includes("message") && parsed.message) {
    post.message = String(parsed.message).trim()
    graphicTextChanged = true
  }
  if (fields.includes("caption") && parsed.caption) {
    post.caption = ensureCampaignCaptionHashtags(String(parsed.caption).trim())
  }
  if (graphicTextChanged && post.imageUrl) post.graphicStale = true
  await saveWeeklyCampaignBatch(batch)
  return batch
}

/**
 * Propose additional posts (review step) without appending yet.
 */
export async function proposeCampaignPosts(opts: {
  batchId: string
  campaignId: string
  count: number
  intent:
    | "suggest"
    | "topics"
    | "related"
    | "different"
    | "custom"
  instructions?: string
  topics?: string[]
}): Promise<{ batch: WeeklyCampaignBatch; proposals: z.infer<typeof postDraftSchema>[] }> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = assertEditable(batch, opts.campaignId)
  const room = Math.max(0, MAX_CAMPAIGN_POSTS - campaign.posts.length)
  if (room === 0) {
    throw new Error(
      `This campaign already has the maximum of ${MAX_CAMPAIGN_POSTS} posts. Delete a post before adding more.`
    )
  }
  const count = Math.min(Math.max(1, opts.count || 1), room, 5)
  const existingTopics = campaign.posts.map((p) => `- ${p.headline}: ${p.topic}`).join("\n")
  const intentHint =
    opts.intent === "topics" && opts.topics?.length
      ? `Create posts for these topics:\n${opts.topics.map((t) => `- ${t}`).join("\n")}`
      : opts.intent === "related"
        ? "Add more posts closely related to the existing campaign topics."
        : opts.intent === "different"
          ? "Explore different safety concerns not already covered."
          : opts.intent === "custom"
            ? `Follow these custom instructions: ${opts.instructions || ""}`
            : `Suggest ${count} additional timely posts that fit this campaign.`

  const notes = [
    intentHint,
    opts.instructions?.trim() && opts.intent !== "custom"
      ? `Additional notes: ${opts.instructions.trim()}`
      : "",
    `Generate exactly ${count} posts.`,
  ]
    .filter(Boolean)
    .join("\n")

  // Reuse expand planner logic but store as proposals.
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set")
  const { default: OpenAI } = await import("openai")
  const openai = new OpenAI({ apiKey })
  const dateCtx = buildCampaignDateContext({
    weekLabel: batch.weekLabel,
    createdAt: batch.createdAt,
  })
  const system = `You are SaferU's weekly public-safety content strategist.
Propose ADDITIONAL posts only — do not rewrite existing ones.
${CONCISE_RULES}
Vary visual concepts / layout styles across proposals.
No third-party commercial logos/brand marks; SaferU logo is AI-embedded from the official logo reference.
${dateCtx.promptBlock}
Return JSON only.`
  const user = `${articleGoalLines(campaign)}
Theme: ${campaign.theme}
Summary: ${campaign.summary}
Why this week: ${campaign.whyThisWeek}
Creative brief: ${JSON.stringify(campaign.creativeBrief || {})}
Existing posts:
${existingTopics}

Admin request:
${notes}

Return JSON: { "posts": [ exactly ${count} posts ] }
Each: topic, headline, message, messageFormat, visualConcept, importantVisualDetails (array), caption.`

  const completion = await openai.chat.completions.create({
    model: researchModel(),
    temperature: 0.45,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  })
  const raw = completion.choices[0]?.message?.content?.trim()
  if (!raw) throw new Error("Propose posts returned empty response")
  const parsed = expandSchema.safeParse(JSON.parse(raw))
  if (!parsed.success) {
    throw new Error(`Propose posts invalid JSON: ${parsed.error.message}`)
  }
  const proposals = parsed.data.posts.slice(0, count)
  campaign.pendingPostProposals = proposals
  await saveWeeklyCampaignBatch(batch)
  return { batch, proposals }
}

/**
 * Confirm pending proposals → append as planned posts (graphics generated separately).
 */
export async function confirmProposedCampaignPosts(opts: {
  batchId: string
  campaignId: string
  /** Optional subset / edited proposals; defaults to stored pending. */
  posts?: z.infer<typeof postDraftSchema>[]
}): Promise<WeeklyCampaignBatch> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = assertEditable(batch, opts.campaignId)
  const proposals = opts.posts?.length
    ? opts.posts
    : campaign.pendingPostProposals || []
  if (!proposals.length) throw new Error("No proposed posts to confirm")

  const room = Math.max(0, MAX_CAMPAIGN_POSTS - campaign.posts.length)
  if (room === 0) {
    throw new Error(
      `This campaign already has the maximum of ${MAX_CAMPAIGN_POSTS} posts.`
    )
  }
  const placement = campaign.defaultLogoPlacement || "auto"
  const logoSize = campaign.defaultLogoSize || "medium"
  const additions = proposals
    .slice(0, room)
    .map((p) => plannedPostFromDraft(p, placement, logoSize))
  campaign.posts = [...campaign.posts, ...additions]
  campaign.pendingPostProposals = null
  if (campaign.status !== "saved") campaign.status = "pending_graphics"
  await saveWeeklyCampaignBatch(batch)
  return batch
}

export async function clearProposedCampaignPosts(opts: {
  batchId: string
  campaignId: string
}): Promise<WeeklyCampaignBatch> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = assertEditable(batch, opts.campaignId)
  campaign.pendingPostProposals = null
  await saveWeeklyCampaignBatch(batch)
  return batch
}

/**
 * Propose an entire-post replacement; original retained until accept.
 */
export async function proposeReplaceCampaignPost(opts: {
  batchId: string
  campaignId: string
  postId: string
  instructions?: string
  mode?: "suggest" | "topic" | "seasonal" | "different"
  topic?: string
}): Promise<WeeklyCampaignBatch> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = assertEditable(batch, opts.campaignId)
  const post = campaign.posts.find((p) => p.id === opts.postId)
  if (!post) throw new Error("Post not found")

  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set")
  const { default: OpenAI } = await import("openai")
  const openai = new OpenAI({ apiKey })
  const dateCtx = buildCampaignDateContext({
    weekLabel: batch.weekLabel,
    createdAt: batch.createdAt,
  })
  const modeHint =
    opts.mode === "topic" && opts.topic
      ? `Replace with this topic: ${opts.topic}`
      : opts.mode === "seasonal"
        ? "Create a more relevant seasonal post for this campaign window."
        : opts.mode === "different"
          ? "Create something completely different within campaign context."
          : "Suggest a different safety topic that still fits the campaign."

  const system = `You are SaferU's weekly public-safety content strategist.
Propose ONE complete replacement post. Do not modify other posts.
The headline and the words on the graphic must serve the goal of this article, in that department's voice.
${CONCISE_RULES}
Follow campaign creative brief (holiday/seasonal when relevant).
No third-party commercial branding.
${dateCtx.promptBlock}
Return JSON only: { "post": { ...fields } }.`
  const user = `${articleGoalLines(campaign)}
Theme: ${campaign.theme}
Why this week: ${campaign.whyThisWeek}
Creative brief: ${JSON.stringify(campaign.creativeBrief || {})}
Current post to replace:
- topic: ${post.topic}
- headline: ${post.headline}
- message: ${post.message}
Mode: ${modeHint}
Admin instructions: ${opts.instructions?.trim() || "(none)"}
Return one replacement with: topic, headline, message, messageFormat, visualConcept, importantVisualDetails (array), caption.`

  const completion = await openai.chat.completions.create({
    model: researchModel(),
    temperature: 0.45,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  })
  const raw = completion.choices[0]?.message?.content?.trim()
  if (!raw) throw new Error("Replace propose returned empty")
  const parsed = replaceSchema.safeParse(JSON.parse(raw))
  if (!parsed.success) throw new Error(`Replace propose invalid: ${parsed.error.message}`)
  const next = parsed.data.post
  post.pendingReplacement = {
    topic: next.topic.trim(),
    headline: next.headline.trim(),
    message: next.message.trim(),
    messageFormat: next.messageFormat,
    visualConcept: next.visualConcept.trim(),
    importantVisualDetails: next.importantVisualDetails.map((d) => d.trim()).filter(Boolean),
    caption: ensureCampaignCaptionHashtags(next.caption.trim()),
    proposedAt: new Date().toISOString(),
  }
  await saveWeeklyCampaignBatch(batch)
  return batch
}

export async function acceptReplaceCampaignPost(opts: {
  batchId: string
  campaignId: string
  postId: string
  accept: boolean
}): Promise<WeeklyCampaignBatch> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = assertEditable(batch, opts.campaignId)
  const post = campaign.posts.find((p) => p.id === opts.postId)
  if (!post) throw new Error("Post not found")
  if (!post.pendingReplacement) throw new Error("No pending replacement")

  if (!opts.accept) {
    post.pendingReplacement = null
    await saveWeeklyCampaignBatch(batch)
    return batch
  }

  const next = post.pendingReplacement
  if (post.imageUrl) {
    post.imageVersions = [
      {
        imageUrl: post.imageUrl,
        unbrandedImageUrl: post.unbrandedImageUrl,
        logoPlacement: post.logoPlacement || "bottom-right",
        logoSize: post.logoSize || "medium",
        createdAt: new Date().toISOString(),
        note: "before-replace-accept",
      },
      ...(post.imageVersions || []),
    ].slice(0, 5)
  }
  post.topic = next.topic
  post.headline = next.headline
  post.message = next.message
  post.messageFormat = next.messageFormat
  post.visualConcept = next.visualConcept
  post.importantVisualDetails = next.importantVisualDetails
  post.caption = ensureCampaignCaptionHashtags(next.caption)
  post.imageUrl = null
  post.unbrandedImageUrl = null
  post.logoComposited = false
  post.graphicStale = false
  post.status = "planned"
  post.error = undefined
  post.failureReason = undefined
  post.pendingReplacement = null
  post.pendingGraphicPreview = null
  if (campaign.status !== "saved") campaign.status = "pending_graphics"
  await saveWeeklyCampaignBatch(batch)
  return batch
}

/**
 * Store an uploaded replacement graphic as a pending preview (accept separately).
 * Expects a data URL; composites SaferU logo when possible.
 */
export async function uploadCampaignGraphicPreview(opts: {
  batchId: string
  campaignId: string
  postId: string
  imageDataUrl: string
  /** If true, treat upload as already branded and skip composite. */
  alreadyBranded?: boolean
}): Promise<WeeklyCampaignBatch> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = assertEditable(batch, opts.campaignId)
  const post = campaign.posts.find((p) => p.id === opts.postId)
  if (!post) throw new Error("Post not found")

  const { storeGraphicStudioImageFromDataUrl } = await import(
    "@/lib/graphic-studio/store-image"
  )
  const { bufferToDataUrl, dataUrlToBuffer } = await import(
    "@/lib/graphic-studio/logo-assets"
  )
  const { compositeAgencyLogo } = await import("@/lib/graphic-studio/logo-composite")
  const { readFile } = await import("fs/promises")
  const path = await import("path")

  const unbranded = dataUrlToBuffer(opts.imageDataUrl)
  if (!unbranded) throw new Error("Invalid image data")

  const idBase = `${campaign.id}-${post.id}-upload-${Date.now().toString(36)}`
  const unbrandedStored = await storeGraphicStudioImageFromDataUrl(
    `${idBase}-base`,
    bufferToDataUrl(unbranded)
  )

  let brandedUrl = unbrandedStored.url
  if (!opts.alreadyBranded) {
    const logoPath = path.resolve(
      process.cwd(),
      "public",
      "images",
      "saferu-logo.png"
    )
    const logo = await readFile(logoPath)
    const placement = post.logoPlacement || campaign.defaultLogoPlacement || "auto"
    const size = post.logoSize || campaign.defaultLogoSize || "medium"
    const branded = await compositeAgencyLogo(unbranded, logo, {
      placement: placement === "auto" ? "bottom-right" : placement,
      size,
      contrastTreatment: false,
    })
    const brandedStored = await storeGraphicStudioImageFromDataUrl(
      `${idBase}-branded`,
      bufferToDataUrl(branded)
    )
    brandedUrl = brandedStored.url
  }

  post.pendingGraphicPreview = {
    imageUrl: brandedUrl,
    unbrandedImageUrl: opts.alreadyBranded ? null : unbrandedStored.url,
    note: "upload-replacement",
    proposedAt: new Date().toISOString(),
  }
  await saveWeeklyCampaignBatch(batch)
  return batch
}

export async function acceptCampaignGraphicPreview(opts: {
  batchId: string
  campaignId: string
  postId: string
  accept: boolean
}): Promise<WeeklyCampaignBatch> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = assertEditable(batch, opts.campaignId)
  const post = campaign.posts.find((p) => p.id === opts.postId)
  if (!post) throw new Error("Post not found")
  if (!post.pendingGraphicPreview) throw new Error("No pending graphic preview")

  if (!opts.accept) {
    post.pendingGraphicPreview = null
    await saveWeeklyCampaignBatch(batch)
    return batch
  }

  const preview = post.pendingGraphicPreview
  if (post.imageUrl) {
    post.imageVersions = [
      {
        imageUrl: post.imageUrl,
        unbrandedImageUrl: post.unbrandedImageUrl,
        logoPlacement: post.logoPlacement || "bottom-right",
        logoSize: post.logoSize || "medium",
        createdAt: new Date().toISOString(),
        note: "before-graphic-accept",
      },
      ...(post.imageVersions || []),
    ].slice(0, 5)
  }
  post.imageUrl = preview.imageUrl
  if (preview.unbrandedImageUrl !== undefined) {
    post.unbrandedImageUrl = preview.unbrandedImageUrl
  }
  post.logoComposited = true
  post.graphicStale = false
  post.status = "ready"
  post.pendingGraphicPreview = null
  post.error = undefined
  post.failureReason = undefined
  refreshCampaignStatus(batch, campaign.id)
  await saveWeeklyCampaignBatch(batch)
  return batch
}

/**
 * Mark posts with likely stale year numerals for targeted regen.
 * Convenience helper — does not auto-regen.
 */
export async function flagStaleYearPosts(opts: {
  batchId: string
  campaignId: string
}): Promise<{ batch: WeeklyCampaignBatch; flagged: string[]; expectedYear: number }> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = assertEditable(batch, opts.campaignId)
  const dateCtx = buildCampaignDateContext({
    weekLabel: batch.weekLabel,
    createdAt: batch.createdAt,
  })
  const expected = dateCtx.upcomingNewYearsYear
  const staleYears = [expected - 2, expected - 1].filter((y) => y >= 2020)
  const flagged: string[] = []
  for (const post of campaign.posts) {
    const hay = `${post.headline} ${post.message} ${post.visualConcept} ${post.caption} ${(post.importantVisualDetails || []).join(" ")}`
    const hasStale = staleYears.some((y) => new RegExp(`\\b${y}\\b`).test(hay))
    if (hasStale) {
      post.revisionInstructions = `Correct holiday year: upcoming New Year must be ${expected} (not a prior year). Prefer omitting year numerals unless clearly useful.`
      if (post.imageUrl) post.graphicStale = true
      flagged.push(post.id)
    }
  }
  await saveWeeklyCampaignBatch(batch)
  return { batch, flagged, expectedYear: expected }
}
