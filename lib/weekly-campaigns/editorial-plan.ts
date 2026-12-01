import "server-only"

import { z } from "zod"
import { CONCISE_MESSAGING_TARGETS } from "@/lib/weekly-campaigns/creative-brief"
import {
  campaignChatParams,
  campaignVisionModels,
  campaignWriterModels,
  isRetryableModelError,
} from "@/lib/weekly-campaigns/campaign-models"
import type { CampaignAgencyAudience, CampaignSource } from "@/lib/weekly-campaigns/types"

const audienceSchema = z.enum(["police", "fire", "emergency_management", "general"])

const draftSchema = z.object({
  weekLabel: z.string().min(1),
  savedRecommendations: z
    .array(
      z.object({
        campaignId: z.string().min(1),
        reason: z.string().min(1),
      })
    )
    .optional()
    .default([]),
  campaigns: z
    .array(
      z.object({
        title: z.string().min(1),
        summary: z.string().min(1),
        theme: z.enum(["seasonal", "weather", "crime_trend", "holiday", "community_safety"]),
        whyThisWeek: z.string().min(1),
        agencyAudience: audienceSchema.default("general"),
        publicationStart: z.string().min(4),
        publicationEnd: z.string().min(4),
        relevantEvent: z.string().optional().default(""),
        timingReason: z.string().min(1),
        evergreen: z.boolean().optional().default(false),
        sources: z
          .array(
            z.object({
              name: z.string().min(1),
              url: z.string().min(1),
            })
          )
          .optional()
          .default([]),
        creativeBrief: z
          .object({
            holidaySeasonalContext: z.string().optional(),
            visualIdentity: z.string().optional(),
            palette: z.string().optional(),
            setting: z.string().optional(),
            motifs: z.array(z.string()).optional(),
            photoIllustrationDirection: z.string().optional(),
            typography: z.string().optional(),
            tone: z.string().optional(),
            include: z.array(z.string()).optional(),
            avoid: z.array(z.string()).optional(),
            brandingRequirements: z.string().optional(),
            layoutVarietyNotes: z.string().optional(),
          })
          .optional(),
        posts: z
          .array(
            z.object({
              topic: z.string().min(1),
              headline: z.string().min(1).max(90),
              message: z.string().min(1).max(600),
              messageFormat: z.enum(["paragraph", "callout", "bullets"]).default("paragraph"),
              visualConcept: z.string().min(1),
              importantVisualDetails: z.array(z.string()).default([]),
              caption: z.string().min(1).max(1800),
            })
          )
          .min(4)
          .max(6),
      })
    )
    .length(3),
})

export type WeeklyCampaignDraft = z.infer<typeof draftSchema>

function extractJson(raw: string): unknown {
  const trimmed = raw.trim().replace(/^```json\s*/i, "").replace(/```$/, "")
  const start = trimmed.indexOf("{")
  const end = trimmed.lastIndexOf("}")
  if (start < 0 || end <= start) throw new Error("Campaign planner did not return JSON")
  return JSON.parse(trimmed.slice(start, end + 1))
}

function extractResponsesText(response: {
  output_text?: string
  output?: ReadonlyArray<{
    type?: string
    content?: ReadonlyArray<{ type?: string; text?: string }>
  }>
}): string | null {
  if (response.output_text?.trim()) return response.output_text.trim()
  for (const item of response.output || []) {
    if (item.type !== "message") continue
    for (const part of item.content || []) {
      if (part.type === "output_text" && part.text) return part.text
    }
  }
  return null
}

function plannerPrompt(dateContext: string, inventory: string): string {
  return `You are SaferU's internal public information officer and creative director.
You plan educational social campaigns that real police departments, fire departments, and emergency management agencies can publish in their own voice.

TODAY AND PUBLICATION WINDOW
${dateContext}

EXISTING SAFERU INVENTORY
${inventory || "(none)"}

EDITORIAL JUDGMENT
Plan what agencies should realistically start sharing during the coming publication week.
Do not build a holiday campaign only because the holiday falls in the same month.
Choose the public-education window. Examples of judgment, not a fixed calendar:
- Late November and early December: shopping safety, package theft, online scams, vehicle break-ins, decorating safety, holiday home security.
- Early to mid-December: Christmas tree fires, holiday electrical and heating safety, winter weather, package theft.
- Mid to late December: holiday travel, cooking safety, home security while away, winter driving.
- About 7–14 days before New Year's Eve: impaired driving, sober rides, fireworks, celebrations, pedestrian safety.
Do not lead with New Year's content in the first week of December.
Adapt this judgment to the actual date. Do not copy these examples as the campaigns.

Before choosing topics, weigh current relevance, publication timing, urgency, educational value, nationwide usefulness, seasonal fit, public-safety impact, and whether SaferU already covered the topic.
Skip topics that are premature, outdated, repetitive, or not useful this week.
Recommend saved campaigns from the inventory when they already fit. Do not ask for near-duplicate new campaigns.

RESEARCH
Use web search when it is available. Prefer NHTSA, NFPA, USFA, FEMA, National Weather Service, CPSC, FTC, FBI, and official public-safety guidance.
Do not invent statistics, crime trends, local incidents, laws, agency statements, or emergency conditions.
Do not imply a national issue is happening in one town unless a source says so.
Save source name and URL. Content must stay usable by agencies across the United States.
Do not invent agency names, phone numbers, or addresses.

ARTICLE GOAL
Each campaign has one goal, stated in its summary and whyThisWeek.
Every headline, on-graphic message, and social caption in that campaign must serve that goal.
Do not add a side lesson the article is not about.

VOICE
Write so the agency who posts it feels like they wrote it.
Match agencyAudience: police sounds like a local officer, fire like a fire educator, emergency management like the office that handles storms, general like a community safety office.
Not a marketing agency, influencer, chatbot, or SaferU advertisement.
No SaferU promotion in captions. The department publishes the caption as their own.

ON-GRAPHIC EDUCATION
Headline: ${CONCISE_MESSAGING_TARGETS.headlineWords}.
Supporting message: ${CONCISE_MESSAGING_TARGETS.supportingWords}.
Combined: ${CONCISE_MESSAGING_TARGETS.totalWords}.
${CONCISE_MESSAGING_TARGETS.guidance}
The graphic must teach a specific action even if nobody reads the caption.
Each post in a campaign must teach a different recommendation that still serves the article goal. Do not make six generic versions of one tip.

MESSAGE VARIETY — REQUIRED
Do not write the posts in one template.
Do not start more than one headline or message with the same words.
Change the writing style and the layout of the words: a direct instruction, a short question then the action, two or three short lines, a specific scene then one step, or one plain sentence when that teaches it better.
messageFormat must match that shape. Do not mark every post "paragraph".
Captions must not share an opening. Do not reuse "We encourage everyone" or "This holiday season" on every post.
visualConcept is a suggestion for the picture, not a layout order. The image model chooses the final design.

CAPTIONS
${CONCISE_MESSAGING_TARGETS.captionWords}.
Introduce the concern, say why it matters when that helps, and give practical steps.
Calm, professional, no hashtag stuffing, no excessive emojis, no fear marketing, no exclamation-point hype.
Do not repeat the graphic word for word.

EACH CAMPAIGN
Exactly 3 campaigns, each with 4 to 6 posts. The editor always chooses among three articles.
Include agencyAudience (police | fire | emergency_management | general), publicationStart and publicationEnd as YYYY-MM-DD, relevantEvent, timingReason, evergreen, sources, and a creativeBrief (holiday context, visual identity, palette, setting, motifs, photo direction, typography, tone, include, avoid, branding, layout variety).
Do not prescribe a layout sequence. The image model decides each graphic.
SaferU's real logo is attached later at the bottom-left or bottom-right. Do not invent badges.

Return JSON only with weekLabel, savedRecommendations [{campaignId, reason}], and campaigns.`
}

async function completeDraft(prompt: string): Promise<{ raw: string; model: string }> {
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set")
  const { default: OpenAI } = await import("openai")
  const openai = new OpenAI({ apiKey })
  let lastError = "Campaign planner failed"

  for (const model of campaignWriterModels()) {
    try {
      const response = await openai.responses.create({
        ...campaignChatParams(model),
        tools: [{ type: "web_search" }],
        input: prompt,
      })
      const text = extractResponsesText(response as never)
      if (text) return { raw: text, model: `${model}+web_search` }
      lastError = "Empty planner response"
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err)
      if (!isRetryableModelError(err) && !/web_search|tool/i.test(lastError)) {
        try {
          const response = await openai.responses.create({
            ...campaignChatParams(model),
            tools: [{ type: "web_search_preview" as never }],
            input: prompt,
          })
          const text = extractResponsesText(response as never)
          if (text) return { raw: text, model: `${model}+web_search_preview` }
        } catch (inner) {
          lastError = inner instanceof Error ? inner.message : String(inner)
        }
      }
    }

    try {
      const completion = await openai.chat.completions.create({
        ...campaignChatParams(model),
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "You are SaferU's public information officer. Return only JSON. Do not invent facts, statistics, or local incidents.",
          },
          { role: "user", content: prompt },
        ],
      })
      const text = completion.choices[0]?.message?.content?.trim()
      if (text) return { raw: text, model }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err)
      if (!isRetryableModelError(err)) break
    }
  }

  throw new Error(lastError)
}

export async function createWeeklyCampaignDraft(opts: {
  dateContext: string
  inventory: string
}): Promise<{ draft: WeeklyCampaignDraft; model: string }> {
  const { raw, model } = await completeDraft(plannerPrompt(opts.dateContext, opts.inventory))
  const parsed = draftSchema.safeParse(extractJson(raw))
  if (!parsed.success) {
    throw new Error(`Campaign planner invalid JSON: ${parsed.error.message}`)
  }
  return { draft: parsed.data, model }
}

export async function reviewCampaignEditorially(summary: string): Promise<{
  summary: string
  model: string
}> {
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) return { summary: "Editorial review skipped: no API key.", model: "none" }
  const { default: OpenAI } = await import("openai")
  const openai = new OpenAI({ apiKey })
  const prompt = `Review this SaferU weekly campaign pack for an internal editor. Do not rewrite the posts.
Check agency voice, actionable education, duplicate tips, publication timing, and whether each caption matches its graphic topic.
Flag only real problems. Return JSON: {"summary":"...","flags":["..."]}.

${summary}`
  for (const model of campaignWriterModels()) {
    try {
      const completion = await openai.chat.completions.create({
        ...campaignChatParams(model),
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: "You are SaferU's editorial reviewer. Return JSON only." },
          { role: "user", content: prompt },
        ],
      })
      const raw = completion.choices[0]?.message?.content?.trim()
      if (!raw) continue
      const data = extractJson(raw) as { summary?: string; flags?: string[] }
      const flags = Array.isArray(data.flags) ? data.flags.map(String).filter(Boolean) : []
      const text = [data.summary || "Editorial review complete.", ...flags.map((flag) => `- ${flag}`)].join(
        "\n"
      )
      return { summary: text, model }
    } catch (err) {
      if (!isRetryableModelError(err)) break
    }
  }
  return { summary: "Editorial review could not be completed. Campaigns are still ready for manual review.", model: "unavailable" }
}

export function visionModelOrder(): string[] {
  return campaignVisionModels()
}

export function asAudience(value: string): CampaignAgencyAudience {
  if (
    value === "police" ||
    value === "fire" ||
    value === "emergency_management" ||
    value === "general"
  ) {
    return value
  }
  return "general"
}

export function cleanSources(sources: { name: string; url: string }[]): CampaignSource[] {
  return sources
    .map((source) => ({ name: source.name.trim(), url: source.url.trim() }))
    .filter((source) => /^https?:\/\//i.test(source.url))
    .slice(0, 8)
}
