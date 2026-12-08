/**
 * Customer-facing wording for AI actions.
 * Never expose exact token holds or per-item costs — plain "Uses AI" only.
 */

/** e.g. "Uses AI." — estimate arg kept for call-site compatibility; not shown. */
export function aiTokenUseCopy(_estimate?: number): string {
  return "Uses AI."
}

/** Short form for helper text. */
export function aiTokenUseShort(_estimate?: number): string {
  return "Uses AI"
}

/** @deprecated Kept for call sites; free helpers use 0 and must not show numbers. */
export const EVENT_CANCELLATION_TOKEN_ESTIMATE = 0

export function cancellationConfirmCopy(opts: {
  channel: string
  kind: "cancellation" | "reschedule"
  replacesSaved: boolean
}): string {
  const base = opts.replacesSaved
    ? `Generate a new ${opts.channel} ${opts.kind} message? This replaces the saved one. `
    : `Generate a ${opts.channel} ${opts.kind} message? `
  return `${base}${aiTokenUseCopy()}`
}

/** Qualitative balance label for Settings — no raw token counts. */
export function tokenBalanceHealthLabel(
  remaining: number,
  quota: number
): "plenty left" | "running low" | "out" {
  const rem = Math.max(0, Math.floor(remaining))
  if (rem <= 0) return "out"
  const q = Math.max(1, Math.floor(quota))
  // Below 20% of monthly quota (or under 20k) reads as running low.
  if (rem < Math.min(20_000, Math.floor(q * 0.2))) return "running low"
  return "plenty left"
}
