import "server-only"

import { z } from "zod"
import {
  campaignChatParams,
  campaignWriterModels,
  isRetryableModelError,
} from "@/lib/weekly-campaigns/campaign-models"
import { defaultCreativeBrief } from "@/lib/weekly-campaigns/creative-brief"
import { buildCampaignDateContext, parseWeekLabelDate } from "@/lib/weekly-campaigns/date-context"
import { gatherNationalCurrentEvents } from "@/lib/weekly-campaigns/current-events-search"
import { campaignTimingText, offSeasonReason } from "@/lib/weekly-campaigns/season-fit"
import { agencyCopyRules } from "@/lib/weekly-campaigns/agency-voice"
import { campaignFromModelJson, normalizeMessageFormat } from "@/lib/weekly-campaigns/draft-normalize"
import { weekSlotFilled, weekSlotShortfall } from "@/lib/weekly-campaigns/campaign-choices"
import { weekKeyFor } from "@/lib/weekly-campaigns/schedule"
import { ensureCampaignCaptionHashtags } from "@/lib/weekly-campaigns/social-hashtags"
import {
  getLatestOpenBatch,
  getWeeklyCampaignBatch,
  saveWeeklyCampaignBatch,
} from "@/lib/weekly-campaigns/store"
import type {
  CampaignAgencyAudience,
  CampaignTheme,
  WeeklyCampaign,
  WeeklyCampaignBatch,
  WeeklyCampaignPost,
} from "@/lib/weekly-campaigns/types"

const messageFormatSchema = z.preprocess(
  (value) => normalizeMessageFormat(value),
  z.enum(["paragraph", "callout", "bullets"])
)

const detailsSchema = z.preprocess((value) => {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean)
  if (typeof value === "string" && value.trim()) {
    return value
      .split(/\n|;|\|/)
      .map((part) => part.replace(/^[-•*\d.)\s]+/, "").trim())
      .filter(Boolean)
  }
  return []
}, z.array(z.string()).default([]))

const postSchema = z.object({
  topic: z.string().min(1),
  headline: z.string().min(1).max(80),
  message: z.string().min(1).max(280),
  messageFormat: messageFormatSchema.default("paragraph"),
  visualConcept: z.string().min(1),
  importantVisualDetails: detailsSchema,
  caption: z.string().min(1).max(1800),
})

const campaignSchema = z.object({
  title: z.string().min(1),
  summary: z.string().min(1),
  theme: z.enum(["seasonal", "weather", "crime_trend", "holiday", "community_safety"]),
  whyThisWeek: z.string().min(1),
  agencyAudience: z
    .enum(["police", "fire", "emergency_management", "general"])
    .default("general"),
  posts: z.array(postSchema).min(1).max(6),
  outreachSubject: z.string().optional().default(""),
  outreachMessage: z.string().optional().default(""),
})

function id(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

function addDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + days))
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, "0")
  const d = String(date.getUTCDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

function extractJson(raw: string): unknown {
  const trimmed = raw.trim().replace(/^```json\s*/i, "").replace(/```$/, "")
  const start = trimmed.indexOf("{")
  const end = trimmed.lastIndexOf("}")
  if (start < 0 || end <= start) throw new Error("The new article did not come back as JSON")
  return JSON.parse(trimmed.slice(start, end + 1))
}

async function writeReplacement(prompt: string): Promise<z.infer<typeof campaignSchema>> {
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set")
  const { default: OpenAI } = await import("openai")
  const openai = new OpenAI({ apiKey })
  let lastError = "Could not write a replacement article"
  for (const model of campaignWriterModels()) {
    try {
      const completion = await openai.chat.completions.create({
        ...campaignChatParams(model),
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "You are SaferU's public information officer. Return only JSON. Do not invent statistics, laws, local incidents, or agency names.",
          },
          { role: "user", content: prompt },
        ],
      })
      const text = completion.choices[0]?.message?.content?.trim()
      if (!text) {
        lastError = "The new article came back empty"
        continue
      }
      const json = extractJson(text)
      const parsed = campaignSchema.safeParse(campaignFromModelJson(json))
      if (!parsed.success) {
        lastError = `The new article was not usable: ${parsed.error.message}`
        continue
      }
      return parsed.data
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err)
      if (!isRetryableModelError(err)) break
    }
  }
  throw new Error(lastError)
}

function avoidList(batch: WeeklyCampaignBatch): string {
  return batch.campaigns
    .filter((campaign) => campaign.status !== "rejected")
    .map((campaign) => `${campaign.title}: ${campaign.posts.map((post) => post.headline).join("; ")}`)
    .join("\n")
}

function campaignFromDraft(
  batch: WeeklyCampaignBatch,
  draft: z.infer<typeof campaignSchema>
): WeeklyCampaign {
  const start = batch.weekKey || weekKeyFor()
  const theme = draft.theme as CampaignTheme
  const posts: WeeklyCampaignPost[] = draft.posts.slice(0, 4).map((post) => ({
    id: id("post"),
    topic: post.topic.trim(),
    headline: post.headline.trim(),
    message: post.message.trim(),
    messageFormat: post.messageFormat,
    visualConcept: post.visualConcept.trim(),
    importantVisualDetails: post.importantVisualDetails,
    caption: ensureCampaignCaptionHashtags(post.caption.trim()),
    imageUrl: null,
    status: "planned",
    logoPlacement: "auto",
    logoSize: "medium",
    renderAttempts: 0,
  }))
  return {
    id: id("camp"),
    title: draft.title.trim(),
    summary: draft.summary.trim(),
    theme,
    whyThisWeek: draft.whyThisWeek.trim(),
    creativeBrief: defaultCreativeBrief({
      theme,
      title: draft.title.trim(),
      whyThisWeek: draft.whyThisWeek.trim(),
      summary: draft.summary.trim(),
      weekLabel: batch.weekLabel,
      createdAt: batch.createdAt,
    }),
    posts,
    status: "pending_graphics",
    defaultLogoPlacement: "auto",
    defaultLogoSize: "medium",
    agencyAudience: draft.agencyAudience as CampaignAgencyAudience,
    outreachSubject: draft.outreachSubject.trim() || undefined,
    outreachMessage: draft.outreachMessage.trim() || undefined,
    publicationStart: start,
    publicationEnd: addDays(start, 6),
    timingReason: draft.whyThisWeek.trim(),
    evergreen: false,
    sources: [],
  }
}

function dateContextForNewArticle(batch: WeeklyCampaignBatch, now = new Date()) {
  const labelDate = parseWeekLabelDate(batch.weekLabel)
  const labelIsThisWeek =
    labelDate != null && Math.abs(labelDate.getTime() - now.getTime()) < 40 * 24 * 60 * 60 * 1000
  return buildCampaignDateContext({
    weekLabel: labelIsThisWeek ? batch.weekLabel : undefined,
    createdAt: labelIsThisWeek ? batch.createdAt : undefined,
    now,
  })
}

async function writeDifferentArticle(batch: WeeklyCampaignBatch): Promise<WeeklyCampaign> {
  const now = new Date()
  const dateCtx = dateContextForNewArticle(batch, now)
  const currentEvents = await gatherNationalCurrentEvents(dateCtx.promptBlock)
  const prompt = `Write one new SaferU public-safety article for this same week.
${dateCtx.promptBlock}

${currentEvents}
If one of those events is not already used below, write this article about it and cite its source.

${agencyCopyRules("general")}
Give the article one clear goal in the summary. Set agencyAudience and write every post in that department's voice. The words on each graphic must be recognizable as this article. A holiday article needs a holiday message, not a generic tip that leaves the occasion out. Keep each graphic short enough to read in a couple of seconds. One action, or a couple of tips. Do not overload it.
Also write outreachSubject and outreachMessage. That email is from SaferU to an agency. Write two or three sentences with substance about what is happening this week and why residents are at risk, then "Remind your residents how to avoid becoming a victim:" and two or three actions from the posts. End with "Find {title} here:" and the literal placeholder {{articleUrl}}. Start with Hi {{name}}. Do not add a signature.

Do not repeat these articles or lessons:
${avoidList(batch) || "(none)"}

Write exactly 4 posts. Each post teaches a different action toward the same goal. Vary the writing style and how the words are laid out. The words can be a bit more educational than a slogan, without overloading the graphic. Vary the picture ideas: a real scene, an illustration, and one cartoon with a light joke that still teaches the article, such as an elf getting pulled over. Do not make every post a cartoon.
No invented statistics, crime trends, laws, phone numbers, or local incidents.
The image model will design each graphic later. visualConcept is only a picture suggestion.

Return JSON: { "campaign": { "title": "", "summary": "", "theme": "seasonal|weather|crime_trend|holiday|community_safety", "whyThisWeek": "", "agencyAudience": "police|fire|emergency_management|general", "outreachSubject": "", "outreachMessage": "Hi {{name}},\\n\\n...\\n\\n{{articleUrl}}", "posts": [ { "topic": "", "headline": "", "message": "", "messageFormat": "paragraph|callout|bullets", "visualConcept": "", "importantVisualDetails": [], "caption": "" } ] } }`
  let draft = await writeReplacement(prompt)
  const reason = offSeasonReason(campaignTimingText(draft), now)
  if (reason) {
    draft = await writeReplacement(
      `${prompt}\n\nThe last draft was rejected: ${reason} Rewrite it for the date above. Do not mention another month or season.`
    )
    const again = offSeasonReason(campaignTimingText(draft), now)
    if (again) throw new Error(again)
  }
  return campaignFromDraft(batch, draft)
}

function choiceCount(batch: WeeklyCampaignBatch): number {
  return batch.campaigns.filter((campaign) => weekSlotFilled(campaign.status)).length
}

/** Add articles until This week has three places filled. A published article keeps its place. */
export async function ensureThreeCampaignChoices(batchId?: string): Promise<{
  batch: WeeklyCampaignBatch
  choices: number
  added: number
}> {
  let batch = batchId ? await getWeeklyCampaignBatch(batchId) : await getLatestOpenBatch()
  if (!batch) throw new Error("Campaign batch not found")
  let added = 0
  let guard = 0
  while (weekSlotShortfall(batch.campaigns.map((campaign) => campaign.status)) > 0 && guard < 3) {
    guard += 1
    try {
      const extra = await writeDifferentArticle(batch)
      const fresh = await getWeeklyCampaignBatch(batch.id)
      if (!fresh) break
      if (weekSlotShortfall(fresh.campaigns.map((campaign) => campaign.status)) === 0) {
        batch = fresh
        break
      }
      fresh.campaigns.push(extra)
      fresh.status = "open"
      await saveWeeklyCampaignBatch(fresh)
      batch = fresh
      added += 1
    } catch (err) {
      console.error("[weekly-campaigns] could not fill the third article", err)
      break
    }
  }
  return { batch, choices: choiceCount(batch), added }
}

export async function replaceCampaignWithNewArticle(opts: {
  batchId: string
  campaignId: string
}): Promise<{ batch: WeeklyCampaignBatch; campaignId: string; choices: number }> {
  const batch = await getWeeklyCampaignBatch(opts.batchId)
  if (!batch) throw new Error("Campaign batch not found")
  const index = batch.campaigns.findIndex((campaign) => campaign.id === opts.campaignId)
  const current = batch.campaigns[index]
  if (!current) throw new Error("Campaign not found")
  if (current.status === "approved") throw new Error("A published article cannot be replaced here")
  if (current.status === "rejected") throw new Error("This article was already removed")

  current.status = "rejected"
  current.decidedAt = new Date().toISOString()
  await saveWeeklyCampaignBatch(batch)
  const replacement = await writeDifferentArticle(batch)
  const latest = await getWeeklyCampaignBatch(opts.batchId)
  if (!latest) throw new Error("Campaign batch not found")
  const liveIndex = latest.campaigns.findIndex((campaign) => campaign.id === opts.campaignId)
  const live = latest.campaigns[liveIndex]
  if (!live) throw new Error("Campaign not found")
  if (live.status === "approved") throw new Error("A published article cannot be replaced here")
  if (live.status !== "rejected") {
    live.status = "rejected"
    live.decidedAt = new Date().toISOString()
    latest.campaigns.splice(liveIndex, 0, replacement)
  } else if (!latest.campaigns.some((campaign) => campaign.id === replacement.id)) {
    latest.campaigns.splice(liveIndex, 0, replacement)
  }
  latest.status = "open"
  await saveWeeklyCampaignBatch(latest)

  const filled = await ensureThreeCampaignChoices(latest.id)
  return {
    batch: filled.batch,
    campaignId: replacement.id,
    choices: filled.choices,
  }
}
