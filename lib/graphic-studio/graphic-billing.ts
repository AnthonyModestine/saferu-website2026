/**
 * Pure Graphic Studio billing / output-usability helpers (no server-only, no I/O).
 *
 * Rules:
 * - A graphic is billable only if a real image payload exists.
 * - The image portion is never billed at less than its fixed estimate just because
 *   the image API returned no token usage (usage is not reported for image calls).
 */

import type { GraphicInspection } from "@/lib/graphic-studio/inspection-types"

/** Smallest decoded size (bytes) we accept as a real image. */
export const MIN_USABLE_GRAPHIC_BYTES = 1024

export function graphicImageIsUsable(dataUrl: unknown): boolean {
  if (typeof dataUrl !== "string") return false
  const match = /^data:image\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim())
  if (!match) return false
  const b64 = match[1].replace(/\s+/g, "")
  // Decoded size ≈ 3/4 of the base64 length (minus padding).
  const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0
  const bytes = Math.floor((b64.length * 3) / 4) - padding
  return bytes >= MIN_USABLE_GRAPHIC_BYTES
}

/**
 * Tokens to settle for a successful graphic generation.
 * Image portion: reported usage when > 0, otherwise the fixed image estimate.
 * Caption portion: reported usage when > 0; estimate if the caption succeeded without usage;
 * zero when the caption failed (customer can regenerate it separately).
 */
export function graphicGenerateSettleTokens(opts: {
  imageTokensUsed?: number | null
  imageEstimate: number
  captionOk: boolean
  captionTokensUsed?: number | null
  captionEstimate: number
}): number {
  const image =
    typeof opts.imageTokensUsed === "number" && opts.imageTokensUsed > 0
      ? Math.floor(opts.imageTokensUsed)
      : Math.max(1, Math.floor(opts.imageEstimate))
  let caption = 0
  // Caption/adjust is free when captionEstimate is 0 — never add usage even if reported.
  if (opts.captionOk && opts.captionEstimate > 0) {
    caption =
      typeof opts.captionTokensUsed === "number" && opts.captionTokensUsed > 0
        ? Math.floor(opts.captionTokensUsed)
        : Math.max(0, Math.floor(opts.captionEstimate))
  }
  return image + caption
}

export type GraphicTextReviewDecision = {
  /** False when the delivered graphic has confirmed materially wrong approved text. */
  billable: boolean
  /** Prominent customer-facing warning; null when nothing needs attention. */
  warning: string | null
  reason: "verified" | "unverified" | "possible_text_issue" | "materially_wrong_text"
}

/**
 * Billing + warning policy for a graphic that is delivered despite a text-fidelity concern.
 * - Confirmed materially wrong text  → deliver for review, DO NOT charge (reservation abandoned).
 * - Possible/unverified text issue   → deliver with a prominent warning, charge normally
 *                                      (the customer can see and fix it; provider cost was real).
 * - Clean / format-only differences  → no warning, charge normally.
 */
export function graphicTextReviewDecision(
  inspection: Pick<GraphicInspection, "textFidelity">
): GraphicTextReviewDecision {
  const tf = inspection.textFidelity
  if (!tf) return { billable: true, warning: null, reason: "verified" }

  const approved = [
    tf.headline.expected ? `Headline: "${tf.headline.expected}"` : "",
    tf.message.expected ? `Message: "${tf.message.expected}"` : "",
  ]
    .filter(Boolean)
    .join("  ")

  if (tf.materiallyWrong) {
    return {
      billable: false,
      reason: "materially_wrong_text",
      warning:
        `Review required — do not post this graphic as is. The wording on the graphic does not match your approved text, ` +
        `and SaferU could not correct it automatically. You were not charged for this graphic. ` +
        `Use an edit to fix the text, or generate again. Approved text — ${approved}`,
    }
  }
  if (tf.unverified) {
    return {
      billable: true,
      reason: "unverified",
      warning:
        `Review required — SaferU could not automatically confirm the wording on this graphic. ` +
        `Read every word against your approved text before posting. ${approved}`,
    }
  }
  if (tf.worst === "spelling" || tf.worst === "moderate" || tf.worst === "material") {
    return {
      billable: true,
      reason: "possible_text_issue",
      warning:
        `Review required — the wording on this graphic may differ slightly from your approved text. ` +
        `Check spelling and every word before posting, or use an edit to fix it. ${approved}`,
    }
  }
  return { billable: true, warning: null, reason: "verified" }
}

const INTERNAL_QA_DETAIL_RE =
  /unavailable|OPENAI_API_KEY|Invalid QA JSON|Malformed QA|Empty QA|ECONN|ETIMEDOUT|timeout|fetch failed|\b(4\d\d|5\d\d)\b|zod|json|schema/i

/**
 * Customer-safe QA failure copy. Never exposes provider/internal detail; always states
 * the customer was not charged and gives a next step.
 */
export function graphicQaFailureMessage(
  detail: string | undefined,
  context: "generate" | "revise" = "generate"
): string {
  const tail =
    context === "revise"
      ? "You were not charged, and your current graphic is unchanged. Try rewording the edit (one small change at a time)."
      : "You were not charged. Your headline and message are still on screen — try Generate again, or shorten the on-graphic message."

  const text = detail?.trim() || ""
  if (!text || INTERNAL_QA_DETAIL_RE.test(text)) {
    return `We couldn't finish SaferU's automatic quality check on this graphic, so it wasn't released. ${tail}`
  }
  const clipped = text.length > 280 ? `${text.slice(0, 277)}…` : text
  return `This graphic didn't pass SaferU's safety and quality inspection (${clipped}). ${tail}`
}
