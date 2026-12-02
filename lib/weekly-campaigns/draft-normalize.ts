import { z } from "zod"

const THEMES = ["seasonal", "weather", "crime_trend", "holiday", "community_safety"] as const
type CampaignThemeName = (typeof THEMES)[number]

const audienceSchema = z.enum(["police", "fire", "emergency_management", "general"])

export const campaignDraftSchema = z.object({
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
        theme: z.enum(THEMES),
        whyThisWeek: z.string().min(1),
        agencyAudience: audienceSchema.default("general"),
        publicationStart: z.string().min(4),
        publicationEnd: z.string().min(4),
        relevantEvent: z.string().optional().default(""),
        timingReason: z.string().min(1),
        evergreen: z.boolean().optional().default(false),
        outreachSubject: z.string().optional().default(""),
        outreachMessage: z.string().optional().default(""),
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

export type WeeklyCampaignDraft = z.infer<typeof campaignDraftSchema>

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function firstText(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = text(record[key])
    if (value) return value
  }
  return ""
}

export function stringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => stringList(item))
  }
  if (typeof value !== "string") return []
  const trimmed = value.trim()
  if (!trimmed) return []
  const clean = (part: string) => part.replace(/^[-•*\d.)\s]+/, "").trim()
  let parts = trimmed
    .split(/\n|;|\|/)
    .map(clean)
    .filter(Boolean)
  if (parts.length === 1 && parts[0]?.includes(",")) {
    const bits = parts[0].split(",").map(clean).filter(Boolean)
    if (bits.length > 1 && bits.every((bit) => bit.length <= 80)) parts = bits
  }
  return parts
}

/** Map a writing-style name onto the three layouts the graphic can use. */
export function normalizeMessageFormat(value: unknown): "paragraph" | "callout" | "bullets" {
  const raw = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_")
  if (
    raw === "callout" ||
    raw === "call_out" ||
    raw === "direct_instruction" ||
    raw === "instruction" ||
    raw === "direct"
  ) {
    return "callout"
  }
  if (
    raw === "bullets" ||
    raw === "bullet" ||
    raw === "list" ||
    raw === "short_lines" ||
    raw === "short_line" ||
    raw === "lines"
  ) {
    return "bullets"
  }
  return "paragraph"
}

function inferTheme(hint: string): CampaignThemeName {
  if (/weather|storm|snow|ice|flood|heat|wind|hurricane/i.test(hint)) return "weather"
  if (/holiday|christmas|hanukkah|kwanzaa|new year|thanksgiving/i.test(hint)) return "holiday"
  if (/theft|scam|crime|burgl|package|porch|vehicle break/i.test(hint)) return "crime_trend"
  if (/season|winter|summer|spring|autumn|fall\b/i.test(hint)) return "seasonal"
  return "community_safety"
}

function normalizeTheme(value: unknown, hint: string): CampaignThemeName {
  const raw = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_")
  if ((THEMES as readonly string[]).includes(raw)) return raw as CampaignThemeName
  if (raw.includes("weather") || raw.includes("storm")) return "weather"
  if (raw.includes("holiday")) return "holiday"
  if (raw.includes("crime")) return "crime_trend"
  if (raw.includes("season")) return "seasonal"
  return inferTheme(hint)
}

function normalizePost(item: unknown): unknown {
  if (!item || typeof item !== "object") return item
  const post = item as Record<string, unknown>
  const headline = firstText(post, ["headline", "title"])
  const topic = firstText(post, ["topic", "lesson", "subject", "focus"]) || headline
  const message = firstText(post, ["message", "onGraphicMessage", "safetyMessage", "copy"])
  return {
    ...post,
    topic,
    headline,
    message,
    messageFormat: normalizeMessageFormat(post.messageFormat ?? post.writingStyle ?? post.style),
    importantVisualDetails: stringList(post.importantVisualDetails ?? post.visualDetails),
  }
}

function normalizeCampaign(item: unknown): unknown {
  if (!item || typeof item !== "object") return item
  const campaign = item as Record<string, unknown>
  const brief =
    campaign.creativeBrief && typeof campaign.creativeBrief === "object"
      ? (campaign.creativeBrief as Record<string, unknown>)
      : undefined
  const title = firstText(campaign, ["title", "name"])
  const summary =
    firstText(campaign, ["summary", "goal", "articleGoal", "description", "overview"]) ||
    text(brief?.holidaySeasonalContext) ||
    text(brief?.visualIdentity)
  const why =
    firstText(campaign, ["whyThisWeek", "why", "reason", "relevance"]) ||
    firstText(campaign, ["timingReason"])
  const hint = `${title} ${summary} ${why}`
  const posts = Array.isArray(campaign.posts) ? campaign.posts.map(normalizePost) : campaign.posts
  return {
    ...campaign,
    title: title || "Public safety",
    summary: summary || why || title || "A practical safety lesson for this week.",
    theme: normalizeTheme(campaign.theme ?? campaign.category, hint),
    whyThisWeek: why || summary || title || "This lesson is useful for agencies to share this week.",
    timingReason: firstText(campaign, ["timingReason"]) || why || summary || title,
    creativeBrief: brief
      ? {
          ...brief,
          motifs: stringList(brief.motifs),
          include: stringList(brief.include),
          avoid: stringList(brief.avoid),
        }
      : brief,
    posts,
  }
}

/** Coerce the planner's JSON into the campaign form before validation. */
export function normalizeCampaignDraft(input: unknown): unknown {
  if (!input || typeof input !== "object") return input
  const root = input as Record<string, unknown>
  const campaigns = Array.isArray(root.campaigns)
    ? root.campaigns
    : root.campaign
      ? [root.campaign]
      : []
  return {
    ...root,
    savedRecommendations: Array.isArray(root.savedRecommendations) ? root.savedRecommendations : [],
    campaigns: campaigns.map(normalizeCampaign),
  }
}

export function campaignFromModelJson(input: unknown): unknown {
  const normalized = normalizeCampaignDraft(
    input && typeof input === "object" && "campaigns" in (input as object)
      ? input
      : { campaigns: [input && typeof input === "object" && "campaign" in (input as object)
          ? (input as { campaign: unknown }).campaign
          : input] }
  ) as { campaigns?: unknown[] }
  return normalized.campaigns?.[0]
}
