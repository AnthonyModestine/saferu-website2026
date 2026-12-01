import { buildCampaignDateContext } from "@/lib/weekly-campaigns/date-context"
import type {
  CampaignCreativeBrief,
  CampaignLogoPlacement,
  CampaignTheme,
  WeeklyCampaign,
} from "@/lib/weekly-campaigns/types"

const DEFAULT_AVOID = [
  "fake department badges or seals",
  "gore or graphic injury",
  "fearmongering drama",
  "walls of text",
  "generic siren/tape filler that does not teach the lesson",
]

/**
 * Campaign-only third-party brand avoid list (prompt helpers).
 * SaferU logo is handed to the image model as a visual reference (AI-embedded) — never invent competitor marks.
 */
export const CAMPAIGN_THIRD_PARTY_BRAND_AVOID = [
  "recognizable commercial logos or wordmarks (Amazon, UPS, FedEx, USPS, Walmart, Target, etc.)",
  "brand names printed on packages, boxes, bags, vehicles, uniforms, or clothing",
  "courier / retailer / shipping company marks or AI-invented brand badges that look commercial",
  "any third-party trademark, seal, or product packaging branding",
]

export function mergeCampaignAvoidList(existing?: string[]): string[] {
  const merged = [...DEFAULT_AVOID, ...CAMPAIGN_THIRD_PARTY_BRAND_AVOID]
  for (const item of existing || []) {
    const trimmed = String(item || "").trim()
    if (!trimmed) continue
    if (!merged.some((m) => m.toLowerCase() === trimmed.toLowerCase())) {
      merged.push(trimmed)
    }
  }
  return merged
}

export function defaultCreativeBrief(opts: {
  theme: CampaignTheme
  title: string
  whyThisWeek: string
  summary?: string
  weekLabel?: string | null
  createdAt?: string | null
  now?: Date
}): CampaignCreativeBrief {
  const dateCtx = buildCampaignDateContext({
    weekLabel: opts.weekLabel,
    createdAt: opts.createdAt,
    now: opts.now,
  })
  const holidayish =
    opts.theme === "holiday" || opts.theme === "seasonal"
      ? opts.whyThisWeek
      : opts.theme === "weather"
        ? `Seasonal weather relevance: ${opts.whyThisWeek}`
        : ""

  const seasonalBase = holidayish || opts.whyThisWeek
  const holidaySeasonalContext = `${seasonalBase}. Publication window: ${dateCtx.publicationWindowLabel}. Upcoming New Year's for this campaign: ${dateCtx.upcomingNewYearsYear} (omit year numerals on graphics unless clearly useful).`

  return {
    theme: opts.theme,
    holidaySeasonalContext,
    visualIdentity: `Cohesive SaferU educational campaign: ${opts.title}`,
    palette:
      opts.theme === "holiday"
        ? "Warm seasonal accents with strong readability contrast; avoid cliché over-decoration"
        : opts.theme === "weather"
          ? "Clear sky/storm-appropriate tones with high-contrast safety typography"
          : "Restrained public-sector palette with strong text contrast",
    setting: "Recognizable community / household / roadway contexts that teach the tip",
    motifs:
      opts.theme === "holiday"
        ? ["seasonal cues that reinforce timing", "practical safety action"]
        : opts.theme === "weather"
          ? ["weather cues", "protective action"]
          : ["clear hazard or safer action"],
    photoIllustrationDirection:
      "Polished educational social graphic — photographic realism or clean illustration that teaches at a glance",
    typography: "Clean professional type; headline larger than support; phone-readable",
    tone: "Calm, helpful police/fire community voice — timely, not generic PSA slogans",
    include: [
      "holiday/seasonal cues when the theme warrants them",
      "one clear teaching visual",
      "concise on-graphic copy",
    ],
    avoid: mergeCampaignAvoidList(),
    brandingRequirements:
      "SaferU logo is the ONLY intentional branding. When the official SaferU logo PNG is attached as a visual reference, you MUST incorporate THAT exact logo into the design at the chosen bottom corner (bottom-left OR bottom-right only): clearly visible/readable via natural scene contrast, preserve proportions and colors (scale only), reserve clear space so text does not cover it. NEVER add a colored square, rectangle, plate, pill, or backdrop behind the logo. Do not invent badges/seals, fake SaferU marks, or third-party logos. Professional brand placement for brand awareness.",
    layoutVarietyNotes:
      "Vary layouts AND on-graphic message length/structure across posts while keeping cohesive palette/motifs: mix realistic photography, professional illustration, minimalist awareness, educational checklists, bold typography, editorial, infographic-style, do/don't comparisons, single-action reminders, and split-image compositions. Message copy may be short punchy lines or slightly longer teaching lines — stay educational and phone-readable, but do not force every post into the same rigid layout or word count. Never sacrifice educational clarity for style.",
  }
}

export function normalizeCampaignCreativeBrief(
  campaign: Pick<
    WeeklyCampaign,
    "theme" | "title" | "whyThisWeek" | "summary" | "creativeBrief"
  > & { weekLabel?: string | null; createdAt?: string | null },
  opts?: { now?: Date }
): CampaignCreativeBrief {
  const base = defaultCreativeBrief({
    theme: campaign.theme,
    title: campaign.title,
    whyThisWeek: campaign.whyThisWeek,
    summary: campaign.summary,
    weekLabel: campaign.weekLabel,
    createdAt: campaign.createdAt,
    now: opts?.now,
  })
  const brief = campaign.creativeBrief
  if (!brief) return base
  return {
    theme: brief.theme || base.theme,
    holidaySeasonalContext: brief.holidaySeasonalContext?.trim() || base.holidaySeasonalContext,
    visualIdentity: brief.visualIdentity?.trim() || base.visualIdentity,
    palette: brief.palette?.trim() || base.palette,
    setting: brief.setting?.trim() || base.setting,
    motifs: Array.isArray(brief.motifs) && brief.motifs.length ? brief.motifs : base.motifs,
    photoIllustrationDirection:
      brief.photoIllustrationDirection?.trim() || base.photoIllustrationDirection,
    typography: brief.typography?.trim() || base.typography,
    tone: brief.tone?.trim() || base.tone,
    include: Array.isArray(brief.include) && brief.include.length ? brief.include : base.include,
    avoid: mergeCampaignAvoidList(
      Array.isArray(brief.avoid) && brief.avoid.length ? brief.avoid : base.avoid
    ),
    brandingRequirements: brief.brandingRequirements?.trim() || base.brandingRequirements,
    layoutVarietyNotes: brief.layoutVarietyNotes?.trim() || base.layoutVarietyNotes,
  }
}

/**
 * Compact creative context injected into visualNotes / strategy for campaign graphics.
 */
export function buildCampaignVisualNotes(opts: {
  brief: CampaignCreativeBrief
  campaignTitle: string
  whyThisWeek: string
  logoPlacement: Exclude<CampaignLogoPlacement, "auto">
  revisionInstructions?: string
  weekLabel?: string | null
  createdAt?: string | null
  now?: Date
  /** Optional per-post layout hint to encourage variety. */
  layoutStyleHint?: string
}): string {
  const corner =
    opts.logoPlacement === "bottom-left" ? "BOTTOM-LEFT" : "BOTTOM-RIGHT"
  const motifs = opts.brief.motifs.filter(Boolean).slice(0, 6).join("; ")
  const include = opts.brief.include.filter(Boolean).slice(0, 6).join("; ")
  const avoid = mergeCampaignAvoidList(opts.brief.avoid).filter(Boolean).slice(0, 12).join("; ")
  const dateCtx = buildCampaignDateContext({
    weekLabel: opts.weekLabel,
    createdAt: opts.createdAt,
    now: opts.now,
  })

  const parts = [
    `CAMPAIGN CREATIVE BRIEF for "${opts.campaignTitle}"`,
    `Why this week: ${opts.whyThisWeek}`,
    dateCtx.promptBlock,
    `Holiday/seasonal context: ${opts.brief.holidaySeasonalContext}`,
    `Visual identity: ${opts.brief.visualIdentity}`,
    `Palette: ${opts.brief.palette}`,
    `Setting: ${opts.brief.setting}`,
    motifs ? `Motifs: ${motifs}` : "",
    `Photo/illustration direction: ${opts.brief.photoIllustrationDirection}`,
    opts.brief.layoutVarietyNotes
      ? `LAYOUT VARIETY (campaign-wide): ${opts.brief.layoutVarietyNotes}`
      : "",
    opts.layoutStyleHint?.trim()
      ? `THIS POST LAYOUT STYLE: ${opts.layoutStyleHint.trim()}`
      : "",
    `Typography: ${opts.brief.typography}`,
    `Tone: ${opts.brief.tone}`,
    include ? `Include: ${include}` : "",
    avoid ? `Avoid: ${avoid}` : "",
    `BRANDING (REQUIRED): Preferred SaferU logo corner = ${corner}. The official SaferU logo file (/images/saferu-logo.png) is attached as a visual reference — incorporate THAT exact logo into the design in the ${corner} corner (~14–18% width): clearly visible and readable via natural scene contrast (place on a quieter area), preserve proportions and colors (scale only — do not stretch/warp), reserve clear empty space so text/subjects do not cover it. NEVER add a colored square, rectangle, plate, pill, highlight box, or backdrop behind the logo. One SaferU logo only — never invent badges/seals, fake SaferU marks, or third-party commercial marks. Bottom-left or bottom-right only.`,
    `YEAR ACCURACY: incidental decorations, banners, clocks, signs must not show a stale year. Upcoming New Year for this window is ${dateCtx.upcomingNewYearsYear}. Prefer omitting year numerals unless clearly useful.`,
    opts.revisionInstructions?.trim()
      ? `REVISION INSTRUCTIONS: ${opts.revisionInstructions.trim()}`
      : "",
  ]

  return parts.filter(Boolean).join("\n")
}

/** Rotate layout styles across posts for visual variety. */
export const CAMPAIGN_LAYOUT_STYLES = [
  "realistic photography",
  "professional illustration",
  "minimalist awareness graphic",
  "educational checklist",
  "bold typography-forward",
  "editorial magazine design",
  "infographic-style",
  "do and don't comparison",
  "single-action safety reminder",
  "split-image composition",
] as const

export function layoutStyleForPostIndex(index: number): string {
  return CAMPAIGN_LAYOUT_STYLES[index % CAMPAIGN_LAYOUT_STYLES.length]!
}

/**
 * Flexible educational messaging guidelines for planners — targets, not rigid locks.
 * Layout and length may vary per post; keep phone-readable and educational.
 */
export const CONCISE_MESSAGING_TARGETS = {
  headlineWords: "3–10 words",
  supportingWords:
    "about 15–35 words when the topic needs context; shorter when a few words teach the action",
  totalWords: "generally 20–45 words combined (headline + message)",
  hardMaxMessageWords: 55,
  captionWords:
    "about 50–120 words for the agency's Facebook/Instagram caption; shorter when the topic is simple",
  guidance:
    "Vary layout when it helps the lesson. Give residents a specific action they can use. Do not pad copy to hit a word count, and do not use generic slogans.",
} as const
