/**
 * Customer-facing wording for what an AI action costs, in AI tokens.
 * Press Center is token-metered: there are no per-generation "credits". Display only; no pricing here.
 */

import { TOKEN_ESTIMATES } from "@/lib/openai-usage"

function fmt(n: number): string {
  return Math.max(0, Math.floor(n)).toLocaleString("en-US")
}

/** e.g. "Uses AI tokens: about 4,000 are held while it runs and you pay only for what is used." */
export function aiTokenUseCopy(estimate: number): string {
  return `Uses AI tokens: about ${fmt(estimate)} are held while it runs, and you pay only for what is actually used.`
}

/** Short form for helper text: "uses AI tokens, about 4,000 held, billed on actual use". */
export function aiTokenUseShort(estimate: number): string {
  return `uses AI tokens (about ${fmt(estimate)} held, billed on actual use)`
}

export const EVENT_CANCELLATION_TOKEN_ESTIMATE = TOKEN_ESTIMATES.eventCancellation

export function cancellationConfirmCopy(opts: {
  channel: string
  kind: "cancellation" | "reschedule"
  replacesSaved: boolean
}): string {
  const base = opts.replacesSaved
    ? `Generate a new ${opts.channel} ${opts.kind} message? This replaces the saved one. `
    : `Generate a ${opts.channel} ${opts.kind} message? `
  return `${base}${aiTokenUseCopy(EVENT_CANCELLATION_TOKEN_ESTIMATE)}`
}
