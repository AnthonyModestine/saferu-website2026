/**
 * Shared (client + server) helpers for AI token exhaustion errors.
 *
 * API contract (403 JSON):
 *   { error: string, code?: "OUT_OF_TOKENS" | "INSUFFICIENT_TOKENS", remaining?: number, required?: number }
 *
 * Business rule: active paid subscribers may purchase packs when remaining === 0
 * (OUT_OF_TOKENS) or when remaining > 0 but below the action estimate (INSUFFICIENT_TOKENS).
 * Server checkout enforces the same eligibility (see token-pack-eligibility.ts).
 */
import {
  MONTHLY_TOKEN_QUOTA,
  OUT_OF_TOKENS_MESSAGE,
} from "@/lib/pio-generations-constants"

export type TokenErrorCode = "OUT_OF_TOKENS" | "INSUFFICIENT_TOKENS"

export type TokenErrorPayload = {
  error: string
  code: TokenErrorCode
  remaining?: number
  required?: number
}

/** Normalized info the UI uses to branch. */
export type TokenErrorInfo = {
  kind: "out" | "insufficient"
  message: string
  remaining?: number
  required?: number
}

export function buildInsufficientTokensMessage(_remaining?: number, _required?: number): string {
  return "You do not have enough AI tokens left for this action. Purchase a pack to continue."
}

export function buildTokenErrorPayload(
  remaining: number,
  required: number
): TokenErrorPayload {
  const rem = Math.max(0, Math.floor(remaining))
  const req = Math.max(0, Math.floor(required))
  if (rem === 0) {
    return { error: OUT_OF_TOKENS_MESSAGE, code: "OUT_OF_TOKENS", remaining: 0, required: req }
  }
  return {
    error: buildInsufficientTokensMessage(rem, req),
    code: "INSUFFICIENT_TOKENS",
    remaining: rem,
    required: req,
  }
}

/** Legacy / fallback detection from the human message only. */
export function isOutOfTokensError(message: unknown): boolean {
  if (typeof message !== "string") return false
  const m = message.trim().toLowerCase()
  if (!m) return false
  return (
    m === OUT_OF_TOKENS_MESSAGE.toLowerCase() ||
    m.includes("used all your ai tokens") ||
    m.includes("purchase a token pack")
  )
}

export function isInsufficientTokensMessage(message: unknown): boolean {
  if (typeof message !== "string") return false
  const m = message.trim().toLowerCase()
  return (
    /needs about [\d,]+ ai tokens/i.test(message) ||
    m.includes("do not have enough ai tokens") ||
    m.includes("not enough ai tokens")
  )
}

function numberOrUndefined(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined
}

/**
 * Parse an API response into a token error, or null when the response is not a token error.
 * Prefers the structured `code`; falls back to message matching for older payloads.
 */
export function parseTokenError(status: number, data: unknown): TokenErrorInfo | null {
  if (status !== 403 || !data || typeof data !== "object") return null
  const d = data as Record<string, unknown>
  const message = typeof d.error === "string" ? d.error : ""
  const remaining = numberOrUndefined(d.remaining)
  const required = numberOrUndefined(d.required)

  if (d.code === "INSUFFICIENT_TOKENS") {
    return { kind: "insufficient", message: message || buildInsufficientTokensMessage(remaining ?? 0, required ?? 0), remaining, required }
  }
  if (d.code === "OUT_OF_TOKENS") {
    return { kind: "out", message: message || OUT_OF_TOKENS_MESSAGE, remaining: remaining ?? 0, required }
  }
  if (isInsufficientTokensMessage(message)) {
    return { kind: "insufficient", message, remaining, required }
  }
  if (isOutOfTokensError(message)) {
    return { kind: "out", message, remaining: remaining ?? 0, required }
  }
  return null
}

/** First day of next calendar month (UTC — matches balance month keys). */
export function nextMonthlyResetDate(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
}

export function formatMonthlyResetLabel(now: Date = new Date()): string {
  return nextMonthlyResetDate(now).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  })
}

export const TOKEN_CARRYOVER_COPY =
  `Purchased tokens carry over from month to month. Your included ` +
  `${MONTHLY_TOKEN_QUOTA.toLocaleString("en-US")} monthly tokens reset at the start of each calendar month.`
