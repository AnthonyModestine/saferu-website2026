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
      "Mix the look across the article. Some posts are a real scene, some a clean illustration, and some a cartoon with a light joke that still teaches the lesson, such as an elf getting pulled over for drinking and driving. Do not make every graphic a cartoon, and do not make every graphic a photograph.",
    typography: "Clean professional type; headline larger than support; phone-readable",
    tone: "Calm, helpful police/fire community voice — timely, not generic PSA slogans",
    include: [
      "holiday/seasonal cues when the theme warrants them",
      "one clear teaching visual",
      "concise on-graphic copy",
    ],
    avoid: mergeCampaignAvoidList(),
    brandingRequirements:
      "SaferU logo is the ONLY intentional branding. When the official SaferU logo PNG is attached as a visual reference, you MUST incorporate THAT exact logo into the design at the chosen bottom corner (bottom-left OR bottom-right only): clearly visible, preserve proportions (scale only). Recolor the wordmark — white, black, or another fitting color — when that makes it easier to see. NEVER add a white box, colored square, rectangle, plate, pill, or backdrop behind the logo. Do not invent badges/seals, fake SaferU marks, or third-party logos.",
    layoutVarietyNotes:
      "The image model chooses the layout and composition for each post. Vary the medium: a real scene, an illustration, or a cartoon with a light joke that still teaches the lesson, such as an elf getting pulled over. Do not assign a fixed template, and do not make every graphic the same kind of picture. Keep the headline and safety message large enough to read on a phone.",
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
    `BRANDING (REQUIRED): Preferred SaferU logo corner = ${corner}. The official SaferU logo file (/images/saferu-logo.png) is attached as a visual reference — incorporate THAT exact logo into the design in the ${corner} corner (~14–18% width): clearly visible, preserve proportions (scale only — do not stretch/warp). Recolor the wordmark — white, black, or another fitting color — when that makes it easier to see. NEVER add a white box, colored square, rectangle, plate, pill, highlight box, or backdrop behind the logo. One SaferU logo only — never invent badges/seals, fake SaferU marks, or third-party commercial marks. Bottom-left or bottom-right only.`,
    `YEAR ACCURACY: incidental decorations, banners, clocks, signs must not show a stale year. Upcoming New Year for this window is ${dateCtx.upcomingNewYearsYear}. Prefer omitting year numerals unless clearly useful.`,
    opts.revisionInstructions?.trim()
      ? `REVISION INSTRUCTIONS: ${opts.revisionInstructions.trim()}`
      : "",
  ]

  return parts.filter(Boolean).join("\n")
}

/**
 * Flexible educational messaging guidelines for planners — targets, not rigid locks.
 * Layout and length may vary per post; keep phone-readable and educational.
 */
const PICTURE_LEANS = [
  "a real scene residents recognize",
  "a clean illustration",
  "a cartoon with a light joke that still teaches the lesson, such as an elf getting pulled over for drinking and driving",
] as const

/** A different picture style for each post, so a campaign is not all photographs or all cartoons. */
export function campaignPictureLean(postId: string): string {
  let n = 0
  for (let i = 0; i < postId.length; i++) n = (n + postId.charCodeAt(i)) % PICTURE_LEANS.length
  return PICTURE_LEANS[n] || PICTURE_LEANS[0]
}

export const CONCISE_MESSAGING_TARGETS = {
  headlineWords: "short enough to read at a glance",
  supportingWords: "one clear thought, or a couple of tips when that teaches it better",
  totalWords: "only what a resident can take in within a couple of seconds",
  hardMaxMessageWords: 45,
  captionWords:
    "the social message under the picture; a little more than the graphic when that helps, still about this article",
  guidance:
    "The headline and the words on the graphic must be about this article, not a generic version of the lesson. If the article is holiday cooking fire safety, the graphic should read as a holiday cooking message, not a year-round kitchen tip that never mentions the holiday. You choose the wording and the layout. Mix the length: one short line, one line that says why, and one set of a couple of tips. The words can be a bit more educational than a slogan when a short reason helps, such as keeping the tree three feet from the fireplace so a spark does not start a fire. Do not overload the graphic or turn it into a lesson plan. Sometimes, not always, leave the literal placeholder [agency name] so the department can type its own name. Do not pad copy to hit a word count.",
} as const
