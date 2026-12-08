/** Extract billed token counts from OpenAI chat/completions (and similar) usage objects. */

export type OpenAIUsageLike = {
  prompt_tokens?: number | null
  completion_tokens?: number | null
  total_tokens?: number | null
  input_tokens?: number | null
  output_tokens?: number | null
} | null | undefined

export function tokensFromOpenAIUsage(usage: OpenAIUsageLike): number {
  if (!usage) return 0
  if (typeof usage.total_tokens === "number" && usage.total_tokens > 0) {
    return Math.floor(usage.total_tokens)
  }
  const prompt = usage.prompt_tokens ?? usage.input_tokens ?? 0
  const completion = usage.completion_tokens ?? usage.output_tokens ?? 0
  const sum = (typeof prompt === "number" ? prompt : 0) + (typeof completion === "number" ? completion : 0)
  return Math.max(0, Math.floor(sum))
}

/**
 * Internal reservation estimates (owner-only). Do not publish these numbers to customers.
 * Free helpers are 0. Graphic generate is held at 6,000 total (caption included / free).
 * First graphic revise per item is free; subsequent revises use graphicStudioRevise.
 */
export const TOKEN_ESTIMATES = {
  pressReleasePackage: 3_000,
  communityRequest: 2_000,
  eventPosts: 4_000,
  eventCancellation: 0,
  generateAll: 5_000,
  graphicStudioPrepare: 0,
  /** Generate path holds this alone (caption is free / included). */
  graphicStudioImage: 6_000,
  graphicStudioCaption: 0,
  /** After the first free revise per graphic item. */
  graphicStudioRevise: 2_000,
  translate: 0,
  customizeMessage: 0,
  postPackage: 4_000,
  localIdeas: 2_000,
  holidayContent: 2_500,
  /** Typical hold for ~4 holidays with backgrounds; use holidayContentTokenHold() to scale. */
  holidayContentWithBackgrounds: 6_000,
  postOpportunities: 3_000,
} as const

/** Max holidays considered when scaling holiday+backgrounds holds. */
export const HOLIDAY_BACKGROUNDS_MAX_COUNT = 12

/**
 * Holiday content reservation.
 * Text-only: flat holidayContent.
 * With backgrounds: scale from the ~4-holiday 6,000 calibration (base + per-holiday), capped.
 */
export function holidayContentTokenHold(
  holidayCount: number,
  includeBackgrounds: boolean
): number {
  if (!includeBackgrounds) return TOKEN_ESTIMATES.holidayContent
  const n = Math.max(1, Math.min(HOLIDAY_BACKGROUNDS_MAX_COUNT, Math.floor(holidayCount)))
  const calibratedFor = 4
  const base = 1_500
  const perHoliday = Math.round(
    (TOKEN_ESTIMATES.holidayContentWithBackgrounds - base) / calibratedFor
  )
  return base + perHoliday * n
}

/**
 * Graphic Studio revise hold: first revise per item is free; later revises use the estimate.
 * `priorRevisionCount` is the record's revision_count before this revise (0 = first).
 */
export function graphicReviseTokenHold(priorRevisionCount: number): number {
  const n = Math.max(0, Math.floor(priorRevisionCount))
  return n > 0 ? TOKEN_ESTIMATES.graphicStudioRevise : 0
}

/**
 * Actual usage when present and positive; otherwise the estimate.
 * Billable paths never settle below 1. Free paths (estimate/reserved 0) stay 0 —
 * callers should short-circuit reserve/settle when the estimate is 0.
 */
export function tokensOrEstimate(actual: number | undefined | null, estimate: number): number {
  if (typeof actual === "number" && actual > 0) return Math.floor(actual)
  const est = Math.floor(estimate)
  if (est <= 0) return 0
  return Math.max(1, est)
}
