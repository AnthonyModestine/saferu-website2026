import "server-only"

import { summarizeRecommendationActions } from "@/lib/agency-recommendation-preferences"
import { getMemberFeedbackList } from "@/lib/member-feedback-store"
import { MEMBER_FEEDBACK_HELP_OPTIONS } from "@/lib/member-feedback-constants"
import { summarizeGraphicQualityInRange } from "@/lib/graphic-studio/quality-metrics"
import { summarizeDraftUse, type DraftUseAction, type DraftUseSession } from "@/lib/metrics-draft-use"
import { summarizeTokenUseInRange } from "@/lib/pio-token-ledger"
import { getSiteTrafficReport } from "@/lib/site-traffic-store"
import type { MetricsOutcomes } from "@/lib/metrics-outcomes-types"
import type { DateRange } from "@/lib/pio-analytics"

export type { MetricsOutcomes } from "@/lib/metrics-outcomes-types"

const FEATURE_LABELS: Record<string, string> = {
  graphic_studio: "Graphic Studio",
  press_center: "Press Center",
  post_generator: "Post ideas",
  events: "Events",
  holiday: "Holidays",
  translate: "Spanish translation",
  local_ideas: "Local ideas",
  customize_message: "Message edits",
  billing: "Billing",
  admin: "Admin adjustments",
  unknown: "Unlabeled",
}

function featureLabel(feature: string): string {
  return FEATURE_LABELS[feature] || feature.replace(/_/g, " ")
}

export async function buildMetricsOutcomes(input: {
  range: DateRange
  sessions: DraftUseSession[]
  actions: DraftUseAction[]
}): Promise<MetricsOutcomes> {
  const drafts = summarizeDraftUse(input.sessions, input.actions)
  const [recommendations, graphics, tokens, survey, visits] = await Promise.all([
    summarizeRecommendationActions(input.range.startMs, input.range.endMs),
    summarizeGraphicQualityInRange(input.range.startMs, input.range.endMs),
    summarizeTokenUseInRange(input.range.startMs, input.range.endMs),
    summarizeSurvey(input.range.startMs, input.range.endMs),
    summarizeVisits(input.range.startMs, input.range.endMs),
  ])

  const productTokens = tokens.byFeature.filter((row) => row.feature !== "admin")
  return {
    draftsKept: { kept: drafts.kept, total: drafts.total, percent: drafts.percent },
    repeatAgencies: drafts.repeatAgencies,
    agenciesWithBothDraftTools: drafts.agenciesWithBothTools,
    agenciesUsingMultipleTokenTools: tokens.agenciesUsingMultipleTools,
    recommendations,
    graphics,
    survey,
    tokens: {
      total: productTokens.reduce((sum, row) => sum + row.tokens, 0),
      byFeature: tokens.byFeature.map((row) => ({ ...row, label: featureLabel(row.feature) })),
    },
    visits,
  }
}

async function summarizeSurvey(startMs: number, endMs: number): Promise<MetricsOutcomes["survey"]> {
  const empty = { responses: 0, average: null, helped: [] as { label: string; count: number }[] }
  try {
    const startSec = Math.floor(startMs / 1000)
    const endSec = Math.ceil(endMs / 1000)
    const rows = (await getMemberFeedbackList()).filter(
      (row) => row.createdAt >= startSec && row.createdAt <= endSec
    )
    if (rows.length === 0) return empty
    const average =
      Math.round((rows.reduce((sum, row) => sum + row.helpfulnessRating, 0) / rows.length) * 10) / 10
    const counts = new Map<string, number>()
    for (const row of rows) {
      for (const value of row.helpedWith || []) {
        counts.set(value, (counts.get(value) || 0) + 1)
      }
    }
    const helped = MEMBER_FEEDBACK_HELP_OPTIONS.map((option) => ({
      label: option.label,
      count: counts.get(option.value) || 0,
    })).filter((row) => row.count > 0)
    return { responses: rows.length, average, helped }
  } catch (err) {
    console.warn("[metrics-outcomes] survey failed:", err instanceof Error ? err.message : err)
    return empty
  }
}

async function summarizeVisits(startMs: number, endMs: number): Promise<MetricsOutcomes["visits"]> {
  try {
    const report = await getSiteTrafficReport({ startMs, endMs, grain: "day" })
    return { pageOpens: report.views, ipAddresses: report.uniqueIps }
  } catch (err) {
    console.warn("[metrics-outcomes] visits failed:", err instanceof Error ? err.message : err)
    return { pageOpens: 0, ipAddresses: 0 }
  }
}
