import "server-only"

import { z } from "zod"
import { researchModel } from "@/lib/graphic-studio/constants"
import { defaultCreativeBrief } from "@/lib/weekly-campaigns/creative-brief"
import { CONCISE_MESSAGING_TARGETS } from "@/lib/weekly-campaigns/creative-brief"
import { buildCampaignDateContext } from "@/lib/weekly-campaigns/date-context"
import { rebrandCampaignGraphic } from "@/lib/weekly-campaigns/generate-graphic"
import {
  getWeeklyCampaignBatch,
  saveWeeklyCampaignBatch,
} from "@/lib/weekly-campaigns/store"
import {
  MAX_CAMPAIGN_POSTS,
  type CampaignCreativeBrief,
  type CampaignEditOp,
  type CampaignLogoPlacement,
  type WeeklyCampaignBatch,
  type WeeklyCampaignPost,
} from "@/lib/weekly-campaigns/types"

const messageFormatSchema = z.preprocess((value) => {
  const raw = String(value ?? "paragraph").trim().toLowerCase()
  if (raw === "plain" || raw === "text" || raw === "paragraph" || raw === "") return "paragraph"
  if (raw === "callout" || raw === "call-out") return "callout"
  if (raw === "bullets" || raw === "bullet" || raw === "list") return "bullets"
  return "paragraph"
}, z.enum(["paragraph", "callout", "bullets"]))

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
  posts: z.array(postDraftSchema).min(1).max(4),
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
  if (campaign.status === "approved" || campaign.status === "rejected") return
  if (campaign.posts.length === 0) {
    campaign.status = "pending_graphics"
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
  logoPlacement: CampaignLogoPlacement = "bottom-right"
): WeeklyCampaignPost {
  return {
    id: id("post"),
    topic: p.topic.trim(),
    headline: p.headline.trim(),
    message: p.message.trim(),
    messageFormat: p.messageFormat,
    visualConcept: p.visualConcept.trim(),
    importantVisualDetails: p.importantVisualDetails.map((d) => d.trim()).filter(Boolean),
    caption: p.caption.trim(),
    imageUrl: null,
    status: "planned",
    logoPlacement,
    renderAttempts: 0,
  }
}

const CONCISE_RULES = `On-graphic messages: headline ${CONCISE_MESSAGING_TARGETS.headlineWords}; supporting ${CONCISE_MESSAGING_TARGETS.supportingWords}; combined ${CONCISE_MESSAGING_TARGETS.totalWords}. Hard cap ~${CONCISE_MESSAGING_TARGETS.hardMaxMessageWords} words in message.`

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
Write like a local police or fire department: clear, calm, helpful.
${CONCISE_RULES}
Captions: Facebook/Instagram ready for a PD/FD.
Visual concepts must teach the lesson and follow the campaign creative brief (holiday/seasonal cues when relevant).
No fake statistics or invented agency names.
No third-party commercial logos/brand marks (Amazon/UPS/FedEx/etc.); SaferU logo is composited later.
${dateCtx.promptBlock}
Return JSON only.`

  const user = `Campaign title: ${campaign.title}
Theme: ${campaign.theme}
Summary: ${campaign.summary}
Why this week: ${campaign.whyThisWeek}
Creative brief: ${JSON.stringify(brief || {})}
Date context: ${dateCtx.promptBlock}

Existing posts (do NOT duplicate these topics):
${existingTopics}

Admin notes — create additional posts covering these requests:
${notes}

Return JSON: { "posts": [ 1–4 new posts ] }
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

  const placement = campaign.defaultLogoPlacement || "bottom-right"
  const additions = parsed.data.posts
    .slice(0, room)
    .map((p) => plannedPostFromDraft(p, placement))

  campaign.posts = [...additions, ...campaign.posts]
  campaign.status = "pending_graphics"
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
${CONCISE_RULES}
No third-party commercial logos/brand marks; SaferU logo is composited later.
${dateCtx.promptBlock}
Return JSON only: { "post": { ...fields } }.`

  const user = `Campaign: ${campaign.title} (${campaign.theme})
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
  post.caption = next.caption.trim()
  post.imageUrl = null
  post.unbrandedImageUrl = null
  post.logoComposited = false
  post.graphicStale = false
  post.status = "planned"
  post.error = undefined
  post.failureReason = undefined
  campaign.status = "pending_graphics"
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
}): Promise<WeeklyCampaignBatch> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = assertEditable(batch, opts.campaignId)
  const room = Math.max(0, MAX_CAMPAIGN_POSTS - campaign.posts.length)
  if (room === 0) {
    throw new Error(`Campaign already has the maximum number of posts (${MAX_CAMPAIGN_POSTS})`)
  }

  const placement = campaign.defaultLogoPlacement || "bottom-right"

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
        placement
      )
    )
    campaign.posts = [...additions, ...campaign.posts]
    campaign.status = "pending_graphics"
    await saveWeeklyCampaignBatch(batch)
    return batch
  }

  const count = Math.min(opts.count || (opts.topics?.length || 1), room, 4)
  const topicHint =
    opts.mode === "topics" && opts.topics?.length
      ? `Create posts for these topics:\n${opts.topics.map((t) => `- ${t}`).join("\n")}`
      : `Suggest ${count} additional timely posts that fit this campaign.`

  // Reuse expand planner with synthetic notes
  return expandCampaignFromNotes({
    batchId: opts.batchId,
    campaignId: opts.campaignId,
    editorNotes: topicHint,
  })
}

export async function setCampaignLogoPlacement(opts: {
  batchId: string
  campaignId: string
  postId?: string
  placement: CampaignLogoPlacement
  /** When true and unbranded base exists, re-composite without AI regen. */
  recompose?: boolean
}): Promise<WeeklyCampaignBatch> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const campaign = assertEditable(batch, opts.campaignId)
  if (opts.placement !== "bottom-left" && opts.placement !== "bottom-right") {
    throw new Error("placement must be bottom-left or bottom-right")
  }

  if (!opts.postId) {
    campaign.defaultLogoPlacement = opts.placement
    for (const p of campaign.posts) {
      p.logoPlacement = opts.placement
    }
  } else {
    const post = campaign.posts.find((p) => p.id === opts.postId)
    if (!post) throw new Error("Post not found")
    post.logoPlacement = opts.placement

    if (opts.recompose !== false && post.unbrandedImageUrl && post.status === "ready") {
      const rebranded = await rebrandCampaignGraphic({
        unbrandedImageUrl: post.unbrandedImageUrl,
        logoPlacement: opts.placement,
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
            createdAt: new Date().toISOString(),
            note: "before-logo-move",
          },
          ...(post.imageVersions || []),
        ].slice(0, 5)
      }
      post.imageUrl = rebranded.brandedImageUrl
      post.logoComposited = true
    }
  }

  await saveWeeklyCampaignBatch(batch)
  return batch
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
  campaign.status = "pending_graphics"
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
        if (op.headline !== undefined) post.headline = op.headline.trim()
        if (op.message !== undefined) post.message = op.message.trim()
        if (op.caption !== undefined) post.caption = op.caption.trim()
        if (op.visualConcept !== undefined) post.visualConcept = op.visualConcept.trim()
        if (op.importantVisualDetails) {
          post.importantVisualDetails = op.importantVisualDetails.map((d) => d.trim()).filter(Boolean)
        }
        if (post.imageUrl) post.graphicStale = true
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

  const user = `Campaign: ${campaign.title}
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
    "set_logo_placement",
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
