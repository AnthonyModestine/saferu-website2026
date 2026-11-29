/**
 * Guarantees an X post fits the 280-character limit without leaving a truncated fragment.
 *
 * Order of preference (never a hard failure when a usable alternative exists):
 *  1. The text already fits: returned untouched.
 *  2. Ask the writer to rewrite it shorter (`retry`), up to `maxRetries` times.
 *  3. Deterministically shorten: drop trailing sentences, then close the lead sentence at its last
 *     clause, then (only as a last resort) a word boundary with an ellipsis.
 *
 * Pure and client-safe so it can be unit tested and used by routes, AI libs and the browser.
 */

import { fitXPost } from "@/lib/pio-copy-guards"

export const X_POST_MAX = 280

export type XFitMethod = "as_is" | "retry" | "shortened"

export type XFitResult = {
  text: string
  method: XFitMethod
  /** True when content was removed deterministically; the PIO should re-read the post. */
  shortened: boolean
  /** True when the lead sentence itself had to be cut (clause or word boundary). */
  degraded: boolean
}

export const X_SHORTENED_REVIEW_NOTE =
  "This X post was shortened to fit the 280-character limit. Read it before posting."

export async function ensureXPostWithinLimit(
  text: string,
  options: {
    max?: number
    /** Rewrites `current` shorter (it is `length` characters). Return null/empty when it cannot. */
    retry?: (current: string, length: number) => Promise<string | null | undefined>
    maxRetries?: number
    tipLine?: string | null
    tipLineIsAnonymous?: boolean | null
  } = {}
): Promise<XFitResult> {
  const max = options.max ?? X_POST_MAX
  let current = (text || "").trim()
  if (current.length <= max) {
    return { text: current, method: "as_is", shortened: false, degraded: false }
  }

  const retries = options.retry ? Math.max(0, options.maxRetries ?? 1) : 0
  for (let attempt = 0; attempt < retries; attempt++) {
    let next: string | null | undefined
    try {
      next = await options.retry!(current, current.length)
    } catch {
      next = null
    }
    const candidate = (next || "").trim()
    if (!candidate) break
    // A retry that is complete and fits is always preferred over a deterministic cut.
    if (candidate.length <= max) {
      return { text: candidate, method: "retry", shortened: false, degraded: false }
    }
    // Still too long: keep the shorter attempt as the base for the deterministic pass.
    if (candidate.length < current.length) current = candidate
  }

  const fitted = fitXPost(current, {
    tipLine: options.tipLine,
    tipLineIsAnonymous: options.tipLineIsAnonymous,
    maxLength: max,
  })
  let finalText = fitted.text.trim()
  let degraded = Boolean(fitted.degraded)
  if (finalText.length > max) {
    // Defensive: fitXPost guarantees this, but never return an over-limit post.
    finalText = `${finalText.slice(0, max - 1).replace(/\s+\S*$/, "").replace(/[,;:\s]+$/, "")}…`
    degraded = true
  }
  return { text: finalText, method: "shortened", shortened: true, degraded }
}
