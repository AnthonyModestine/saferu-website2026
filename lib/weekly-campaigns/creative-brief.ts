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

export function defaultCreativeBrief(opts: {
  theme: CampaignTheme
  title: string
  whyThisWeek: string
  summary?: string
}): CampaignCreativeBrief {
  const holidayish =
    opts.theme === "holiday" || opts.theme === "seasonal"
      ? opts.whyThisWeek
      : opts.theme === "weather"
        ? `Seasonal weather relevance: ${opts.whyThisWeek}`
        : ""

  return {
    theme: opts.theme,
    holidaySeasonalContext: holidayish || opts.whyThisWeek,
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
    avoid: [...DEFAULT_AVOID],
    brandingRequirements:
      "Leave chosen bottom corner clear of text/critical subjects for programmatic SaferU logo composite. Do not draw any logo, badge, or seal.",
  }
}

export function normalizeCampaignCreativeBrief(
  campaign: Pick<WeeklyCampaign, "theme" | "title" | "whyThisWeek" | "summary" | "creativeBrief">
): CampaignCreativeBrief {
  const base = defaultCreativeBrief({
    theme: campaign.theme,
    title: campaign.title,
    whyThisWeek: campaign.whyThisWeek,
    summary: campaign.summary,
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
    avoid: Array.isArray(brief.avoid) && brief.avoid.length ? brief.avoid : base.avoid,
    brandingRequirements: brief.brandingRequirements?.trim() || base.brandingRequirements,
  }
}

/**
 * Compact creative context injected into visualNotes / strategy for campaign graphics.
 */
export function buildCampaignVisualNotes(opts: {
  brief: CampaignCreativeBrief
  campaignTitle: string
  whyThisWeek: string
  logoPlacement: CampaignLogoPlacement
  revisionInstructions?: string
}): string {
  const corner =
    opts.logoPlacement === "bottom-left" ? "BOTTOM-LEFT" : "BOTTOM-RIGHT"
  const motifs = opts.brief.motifs.filter(Boolean).slice(0, 6).join("; ")
  const include = opts.brief.include.filter(Boolean).slice(0, 6).join("; ")
  const avoid = opts.brief.avoid.filter(Boolean).slice(0, 8).join("; ")

  const parts = [
    `CAMPAIGN CREATIVE BRIEF for "${opts.campaignTitle}"`,
    `Why this week: ${opts.whyThisWeek}`,
    `Holiday/seasonal context: ${opts.brief.holidaySeasonalContext}`,
    `Visual identity: ${opts.brief.visualIdentity}`,
    `Palette: ${opts.brief.palette}`,
    `Setting: ${opts.brief.setting}`,
    motifs ? `Motifs: ${motifs}` : "",
    `Photo/illustration direction: ${opts.brief.photoIllustrationDirection}`,
    `Typography: ${opts.brief.typography}`,
    `Tone: ${opts.brief.tone}`,
    include ? `Include: ${include}` : "",
    avoid ? `Avoid: ${avoid}` : "",
    `BRANDING: Leave the ${corner} corner clear of text and critical subjects (~18% width zone). SaferU logo is composited AFTER generation — do NOT draw any logo, badge, seal, or wordmark.`,
    opts.revisionInstructions?.trim()
      ? `REVISION INSTRUCTIONS: ${opts.revisionInstructions.trim()}`
      : "",
  ]

  return parts.filter(Boolean).join("\n")
}

/** Concise on-graphic messaging targets for planners. */
export const CONCISE_MESSAGING_TARGETS = {
  headlineWords: "3–8 words",
  supportingWords: "8–20 words",
  totalWords: "about 15–35 words combined (headline + message)",
  hardMaxMessageWords: 35,
} as const
