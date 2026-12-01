import "server-only"

import { z } from "zod"
import { researchModel } from "@/lib/graphic-studio/constants"
import { defaultCreativeBrief } from "@/lib/weekly-campaigns/creative-brief"
import { CONCISE_MESSAGING_TARGETS } from "@/lib/weekly-campaigns/creative-brief"
import { buildCampaignDateContext } from "@/lib/weekly-campaigns/date-context"
import { saveWeeklyCampaignBatch } from "@/lib/weekly-campaigns/store"
import type {
  CampaignCreativeBrief,
  CampaignTheme,
  WeeklyCampaign,
  WeeklyCampaignBatch,
  WeeklyCampaignPost,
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

const stringListSchema = z.preprocess((value) => {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean)
  }
  if (typeof value === "string") {
    return value
      .split(/\n|;|,/)
      .map((part) => part.trim())
      .filter(Boolean)
  }
  return []
}, z.array(z.string()).default([]))

const creativeBriefSchema = z
  .object({
    holidaySeasonalContext: z.string().min(1).optional(),
    visualIdentity: z.string().min(1).optional(),
    palette: z.string().min(1).optional(),
    setting: z.string().min(1).optional(),
    motifs: stringListSchema.optional(),
    photoIllustrationDirection: z.string().min(1).optional(),
    typography: z.string().min(1).optional(),
    tone: z.string().min(1).optional(),
    include: stringListSchema.optional(),
    avoid: stringListSchema.optional(),
    brandingRequirements: z.string().min(1).optional(),
  })
  .optional()

const planSchema = z.object({
  weekLabel: z.string().min(1),
  campaigns: z
    .array(
      z.object({
        title: z.string().min(1),
        summary: z.string().min(1),
        theme: z.enum(["seasonal", "weather", "crime_trend", "holiday", "community_safety"]),
        whyThisWeek: z.string().min(1),
        creativeBrief: creativeBriefSchema,
        posts: z
          .array(
            z.object({
              topic: z.string().min(1),
              headline: z.string().min(1).max(80),
              message: z.string().min(1).max(280),
              messageFormat: messageFormatSchema.default("paragraph"),
              visualConcept: z.string().min(1),
              importantVisualDetails: visualDetailsSchema,
              caption: z.string().min(1),
            })
          )
          .min(4)
          .max(6),
      })
    )
    .min(2)
    .max(3),
})

function id(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

function weekContext(): string {
  const now = new Date()
  const month = now.toLocaleString("en-US", { month: "long", timeZone: "America/New_York" })
  const weekday = now.toLocaleString("en-US", { weekday: "long", timeZone: "America/New_York" })
  const day = now.toLocaleString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "America/New_York",
  })
  const dateCtx = buildCampaignDateContext({ now })
  return [
    `Today is ${weekday}, ${day} (US Eastern). Current month: ${month}.`,
    dateCtx.promptBlock,
  ].join("\n")
}

function mergeCreativeBrief(
  theme: CampaignTheme,
  title: string,
  whyThisWeek: string,
  summary: string,
  partial: z.infer<typeof creativeBriefSchema> | undefined,
  dateMeta: { weekLabel?: string; createdAt?: string }
): CampaignCreativeBrief {
  const base = defaultCreativeBrief({
    theme,
    title,
    whyThisWeek,
    summary,
    weekLabel: dateMeta.weekLabel,
    createdAt: dateMeta.createdAt,
  })
  if (!partial) return base
  return {
    theme,
    holidaySeasonalContext:
      partial.holidaySeasonalContext?.trim() || base.holidaySeasonalContext,
    visualIdentity: partial.visualIdentity?.trim() || base.visualIdentity,
    palette: partial.palette?.trim() || base.palette,
    setting: partial.setting?.trim() || base.setting,
    motifs:
      partial.motifs && partial.motifs.length > 0 ? partial.motifs : base.motifs,
    photoIllustrationDirection:
      partial.photoIllustrationDirection?.trim() || base.photoIllustrationDirection,
    typography: partial.typography?.trim() || base.typography,
    tone: partial.tone?.trim() || base.tone,
    include:
      partial.include && partial.include.length > 0 ? partial.include : base.include,
    avoid:
      partial.avoid && partial.avoid.length > 0
        ? [...new Set([...base.avoid, ...partial.avoid])]
        : base.avoid,
    brandingRequirements:
      partial.brandingRequirements?.trim() || base.brandingRequirements,
    layoutVarietyNotes: base.layoutVarietyNotes,
  }
}

export async function planWeeklyCampaignBatch(): Promise<WeeklyCampaignBatch> {
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set")

  const { default: OpenAI } = await import("openai")
  const openai = new OpenAI({ apiKey })

  const system = `You are SaferU's weekly public-safety content strategist.
SaferU publishes free safety campaigns that police and fire departments (and EMS / emergency management / local government) share to keep their communities safe.

Create 2 or 3 distinct campaign OPTIONS for THIS week only.
IMPORTANT: You are planning copy + creative direction only. Graphics are NOT generated yet — an admin will SELECT one campaign and then generate graphics.

Prioritize:
- seasonal timing (back to school, holidays, summer heat, winter weather)
- weather threats that are currently relevant in the US (hurricanes, severe storms, flooding, heat, freeze, wildfire smoke when in season)
- timely crime / scam / traffic safety trends that agencies commonly post about
- community safety education that feels timely, not generic filler
- When a holiday or seasonal moment is near, make holiday/seasonal VISUAL cues explicit in the campaign creativeBrief (motifs, palette, setting) so graphics look festive/timely — not generic.

VOICE:
Write like a local police or fire department speaking to residents — clear, calm, helpful, and human.
Not corporate. Not fearmongering. Not generic PSA slogans ("stay safe", "safety starts with you").

ON-GRAPHIC MESSAGE LENGTH — CONCISE EDUCATIONAL (STRICT):
- Headline: ${CONCISE_MESSAGING_TARGETS.headlineWords}
- Supporting message: ${CONCISE_MESSAGING_TARGETS.supportingWords}
- Combined headline + message: ${CONCISE_MESSAGING_TARGETS.totalWords}
- Hard cap: ~${CONCISE_MESSAGING_TARGETS.hardMaxMessageWords} words in the message field
Phone-sized graphics must read in a glance. Prefer punchy teaching lines over paragraphs.
Do NOT write walls of text. Captions (for social share) may be longer (2–4 sentences) — that is separate from on-graphic message.

Other rules:
- Each campaign must have a clear theme and 4 to 6 social posts.
- Captions: Facebook/Instagram ready for an agency to post — 2–4 sentences, community-facing, no hashtag stuffing.
- Visual concepts must teach the lesson (hazard or safer action), not generic sirens/tape.
- Do not invent fake statistics, laws, or named local agencies.
- Campaigns should feel different from each other (not three versions of the same tip).
- Branding note: SaferU logo will be AI-embedded into graphics from the official logo reference — do not invent department names or logos in the copy.
- Third-party branding: NEVER include recognizable commercial logos, Amazon/UPS/FedEx/USPS marks, brand names on packages/vehicles/clothing, or AI-invented brand badges. SaferU logo (AI-embedded from official reference) is the ONLY intentional branding.
- Holiday year: use the upcoming holiday year implied by THIS week's publication window (see DATE CONTEXT). Do not use stale years (e.g. do not invent 2025 New Year's when the window is late 2026 → New Year's 2027). Prefer omitting year numerals on graphics unless the year clearly helps.
- Every campaign MUST include a creativeBrief with holiday/seasonal context, visual identity, palette, setting, motifs, photo/illustration direction, typography, tone, include[], avoid[], brandingRequirements.
- creativeBrief.avoid MUST include third-party commercial branding prohibitions.
- Creative variety: across posts in a campaign, vary visualConcept layouts (realistic photography, illustration, checklist, bold typography, infographic, do/don't, split-image, minimalist) while keeping cohesive palette/motifs. Never sacrifice educational clarity.

Return JSON only.`

  const user = `${weekContext()}

Plan this week's SaferU Safety Campaign options for What's New.
Return JSON with weekLabel and campaigns[].`

  const completion = await openai.chat.completions.create({
    model: researchModel(),
    temperature: 0.4,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: system },
      {
        role: "user",
        content: `${user}

Return a JSON object with:
- weekLabel (string)
- campaigns (array of 2–3): title, summary, theme (seasonal|weather|crime_trend|holiday|community_safety), whyThisWeek, creativeBrief, posts (array of 4–6)

creativeBrief fields:
- holidaySeasonalContext (string) — concrete holiday/season timing for THIS week
- visualIdentity, palette, setting, photoIllustrationDirection, typography, tone, brandingRequirements (strings)
- motifs, include, avoid (arrays of short strings)

For each post use EXACTLY these fields:
- topic (string)
- headline (string) — 3–8 words
- message (string) — concise supporting line, ~8–20 words; total with headline ~15–35 words
- messageFormat: ONLY one of "paragraph" | "callout" | "bullets" (never "plain")
- visualConcept (string) — must reflect campaign creativeBrief / holiday cues when relevant
- importantVisualDetails: an ARRAY of short strings (never a single string)
- caption (string) — ready for a PD/FD Facebook post (may be longer than on-graphic message)`
      },
    ],
  })
  const raw = completion.choices[0]?.message?.content?.trim()
  if (!raw) throw new Error("Campaign planner returned empty response")
  const result = planSchema.safeParse(JSON.parse(raw))
  if (!result.success) throw new Error(`Campaign planner invalid JSON: ${result.error.message}`)
  const parsed = result.data

  const now = new Date().toISOString()
  const weekLabel = parsed.weekLabel.trim()
  const campaigns: WeeklyCampaign[] = parsed.campaigns.map((c) => {
    const posts: WeeklyCampaignPost[] = c.posts.map((p) => ({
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
      logoPlacement: "auto",
      logoSize: "medium",
      renderAttempts: 0,
    }))
    const theme = c.theme as CampaignTheme
    return {
      id: id("camp"),
      title: c.title.trim(),
      summary: c.summary.trim(),
      theme,
      whyThisWeek: c.whyThisWeek.trim(),
      creativeBrief: mergeCreativeBrief(
        theme,
        c.title.trim(),
        c.whyThisWeek.trim(),
        c.summary.trim(),
        c.creativeBrief,
        { weekLabel, createdAt: now }
      ),
      posts,
      status: "pending_graphics",
      defaultLogoPlacement: "auto",
      defaultLogoSize: "medium",
    }
  })

  const batch: WeeklyCampaignBatch = {
    id: id("week"),
    weekLabel,
    createdAt: now,
    updatedAt: now,
    status: "open",
    campaigns,
    selectedCampaignId: null,
  }

  await saveWeeklyCampaignBatch(batch)
  return batch
}
