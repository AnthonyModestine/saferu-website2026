/**
 * Weekly Campaigns model choices. Customer Graphic Studio, Press Center, and
 * the AI Post Generator keep their own configuration.
 *
 * Image generation stays on gpt-image-2.5-sunburst. gpt-image-2.6-sunburst
 * exists and accepts the same image-edit endpoint, but it is not the default
 * until SaferU has a side-by-side of real campaign graphics. Set
 * SAFERU_CAMPAIGN_IMAGE_MODEL to try it without changing customer tools.
 *
 * gpt-6.2-astra is not used. Weekly planning does not need the higher-cost
 * model. gpt-6.2-sol is the writer, with gpt-4.1 as a fallback if this
 * account cannot call Sol. gpt-6.1-terra inspects graphics, with gpt-4o-mini
 * as the fallback.
 */

export const CAMPAIGN_IMAGE_MODEL_DEFAULT = "gpt-image-2.5-sunburst"
export const CAMPAIGN_WRITER_MODEL_DEFAULT = "gpt-6.2-sol"
export const CAMPAIGN_WRITER_FALLBACK = "gpt-4.1"
export const CAMPAIGN_VISION_MODEL_DEFAULT = "gpt-6.1-terra"
export const CAMPAIGN_VISION_FALLBACK = "gpt-4o-mini"

export function campaignImageModel(): string {
  return process.env.SAFERU_CAMPAIGN_IMAGE_MODEL?.trim() || CAMPAIGN_IMAGE_MODEL_DEFAULT
}

export function campaignWriterModels(): string[] {
  const preferred = process.env.SAFERU_CAMPAIGN_TEXT_MODEL?.trim() || CAMPAIGN_WRITER_MODEL_DEFAULT
  return preferred === CAMPAIGN_WRITER_FALLBACK
    ? [preferred]
    : [preferred, CAMPAIGN_WRITER_FALLBACK]
}

export function campaignVisionModels(): string[] {
  const preferred = process.env.SAFERU_CAMPAIGN_QA_MODEL?.trim() || CAMPAIGN_VISION_MODEL_DEFAULT
  return preferred === CAMPAIGN_VISION_FALLBACK
    ? [preferred]
    : [preferred, CAMPAIGN_VISION_FALLBACK]
}

export function campaignChatParams(model: string): { model: string; temperature?: number } {
  if (/^gpt-6/i.test(model)) return { model }
  return { model, temperature: 0.4 }
}

export function isRetryableModelError(err: unknown): boolean {
  const detail = (err instanceof Error ? err.message : String(err)).toLowerCase()
  return (
    detail.includes("model") ||
    detail.includes("404") ||
    detail.includes("not found") ||
    detail.includes("unsupported") ||
    detail.includes("temperature") ||
    detail.includes("reasoning")
  )
}

/** Rough internal estimates. These do not bill customer tokens. */
export const CAMPAIGN_COST_ESTIMATES = {
  textUsd: 0.08,
  imageUsd: 0.4,
  correctionUsd: 0.4,
} as const

export function campaignImageCap(): number {
  const raw = Number(process.env.SAFERU_CAMPAIGN_WEEKLY_IMAGE_CAP)
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 24
}

export function campaignBudgetUsd(): number {
  const raw = Number(process.env.SAFERU_CAMPAIGN_WEEKLY_BUDGET_USD)
  return Number.isFinite(raw) && raw > 0 ? raw : 30
}

export function budgetBlocksGeneration(usage: {
  imageCalls: number
  estimatedUsd: number
}): { blocked: boolean; reason?: string } {
  if (usage.imageCalls >= campaignImageCap()) {
    return {
      blocked: true,
      reason: `Weekly image cap reached (${campaignImageCap()}). Completed graphics were kept.`,
    }
  }
  if (usage.estimatedUsd >= campaignBudgetUsd()) {
    return {
      blocked: true,
      reason: `Weekly estimated budget reached ($${campaignBudgetUsd()}). Completed graphics were kept.`,
    }
  }
  return { blocked: false }
}
