import {
  buildCampaignDateContext,
  upcomingNewYearsYear,
} from "@/lib/weekly-campaigns/date-context"
import type { WeeklyCampaign, WeeklyCampaignBatch } from "@/lib/weekly-campaigns/types"

export type CampaignTimelinessIssue = {
  code:
    | "holiday_past"
    | "wrong_year"
    | "seasonal_mismatch"
    | "intended_date_past"
  message: string
  severity: "warn" | "info"
}

export type CampaignTimelinessReport = {
  campaignId: string
  issues: CampaignTimelinessIssue[]
  expectedNewYearsYear: number
  publicationWindowLabel: string
}

const HOLIDAY_KEYWORDS =
  /\b(christmas|xmas|hanukkah|hanukah|new\s*year'?s?|july\s*4|fourth\s*of\s*july|independence\s*day|thanksgiving|halloween|valentine|easter|labor\s*day|memorial\s*day|back[\s-]?to[\s-]?school)\b/i

const WINTER =
  /\b(winter|snow|ice|blizzard|freeze|hypothermia|holiday\s+light|fireplace|candle|tree\s+fire)\b/i
const SUMMER =
  /\b(summer|heat\s*wave|heatstroke|bbq|grill|pool|hurricane\s+season|july)\b/i
const SPRING = /\b(spring|flood\s+season|tornado\s+season|severe\s+weather\s+week)\b/i
const FALL = /\b(fall|autumn|leaf|halloween|thanksgiving)\b/i

/**
 * Non-destructive timeliness check for reopening saved / older drafts.
 * Never auto-regenerates or deletes — notify + offer update only.
 */
export function assessCampaignTimeliness(opts: {
  campaign: WeeklyCampaign
  batch: Pick<WeeklyCampaignBatch, "weekLabel" | "createdAt">
  now?: Date
}): CampaignTimelinessReport {
  const now = opts.now ?? new Date()
  const dateCtx = buildCampaignDateContext({
    weekLabel: opts.batch.weekLabel,
    createdAt: opts.batch.createdAt,
    now,
  })
  const expectedNye = upcomingNewYearsYear(now)
  const issues: CampaignTimelinessIssue[] = []

  const haystack = [
    opts.campaign.title,
    opts.campaign.summary,
    opts.campaign.whyThisWeek,
    opts.campaign.creativeBrief?.holidaySeasonalContext || "",
    ...opts.campaign.posts.flatMap((p) => [
      p.headline,
      p.message,
      p.caption,
      p.topic,
    ]),
  ].join("\n")

  // Wrong year numerals relative to today's upcoming New Year window.
  const yearMentions = haystack.match(/\b(20\d{2})\b/g) || []
  const staleYears = [
    ...new Set(
      yearMentions
        .map((y) => Number(y))
        .filter((y) => y !== expectedNye && y !== now.getFullYear() && y < expectedNye)
    ),
  ]
  if (staleYears.length > 0) {
    issues.push({
      code: "wrong_year",
      severity: "warn",
      message: `Copy mentions ${staleYears.join(", ")} but the upcoming New Year for publishing now is ${expectedNye}. Consider updating year references.`,
    })
  }

  if (opts.campaign.intendedPublishAt) {
    const intended = new Date(opts.campaign.intendedPublishAt)
    if (!Number.isNaN(intended.getTime()) && intended.getTime() < now.getTime() - 86400000) {
      issues.push({
        code: "intended_date_past",
        severity: "info",
        message: `Intended publish date (${opts.campaign.intendedPublishAt.slice(0, 10)}) has passed — pick a new window or publish when ready. Nothing was auto-published.`,
      })
    }
  }

  const month = now.getMonth() + 1 // 1–12
  const hasHoliday = HOLIDAY_KEYWORDS.test(haystack)
  if (hasHoliday) {
    // Rough holiday seasonality: Christmas/NY language in Feb–Oct is likely past.
    if (
      /\b(christmas|xmas|hanukkah|hanukah|new\s*year'?s?)\b/i.test(haystack) &&
      month >= 2 &&
      month <= 10
    ) {
      issues.push({
        code: "holiday_past",
        severity: "warn",
        message:
          "This campaign still reads as a winter holiday / New Year pack, but that season may have passed. Offer an update before publishing.",
      })
    }
    if (
      /\b(july\s*4|fourth\s*of\s*july|independence\s*day)\b/i.test(haystack) &&
      (month <= 4 || month >= 9)
    ) {
      issues.push({
        code: "holiday_past",
        severity: "warn",
        message:
          "July 4th framing looks out of season for the current calendar. Consider refreshing the theme.",
      })
    }
  }

  // Seasonal mismatch (soft).
  if (WINTER.test(haystack) && month >= 5 && month <= 9) {
    issues.push({
      code: "seasonal_mismatch",
      severity: "info",
      message:
        "Winter-leaning safety cues may be out of season now. Review before publishing.",
    })
  } else if (SUMMER.test(haystack) && (month <= 3 || month >= 11)) {
    issues.push({
      code: "seasonal_mismatch",
      severity: "info",
      message:
        "Summer-leaning safety cues may be out of season now. Review before publishing.",
    })
  } else if (SPRING.test(haystack) && (month <= 1 || month >= 7)) {
    issues.push({
      code: "seasonal_mismatch",
      severity: "info",
      message: "Spring severe-weather framing may need a refresh for the current month.",
    })
  } else if (FALL.test(haystack) && month >= 1 && month <= 7) {
    issues.push({
      code: "seasonal_mismatch",
      severity: "info",
      message: "Fall / autumn framing may be out of season. Review before publishing.",
    })
  }

  return {
    campaignId: opts.campaign.id,
    issues,
    expectedNewYearsYear: expectedNye,
    publicationWindowLabel: dateCtx.publicationWindowLabel,
  }
}

export function summarizeTimeliness(
  reports: CampaignTimelinessReport[]
): CampaignTimelinessIssue[] {
  return reports.flatMap((r) => r.issues)
}
