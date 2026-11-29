/**
 * Pure helpers for the token-pack purchase confirmation shown after Stripe Checkout.
 * Client-safe (no server-only imports) so they can be unit tested.
 *
 * The confirmation is never auto-dismissed: the customer must be able to read how many tokens
 * they bought and that they can keep working, so it stays until they click a button.
 */

export type TokenPackPurchase = {
  /** Tokens bought in this purchase, or null when unknown (confirmation still shown). */
  tokens: number | null
  /** Balance after the purchase, when known. */
  remaining: number | null
}

export type TokenPackBroadcast = TokenPackPurchase & {
  type: "token-pack-updated"
  at: number
}

function positiveInt(n: unknown): number | null {
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : null
}

export function formatTokenCount(n: number): string {
  return Math.max(0, Math.floor(n)).toLocaleString("en-US")
}

export function normalizePurchase(input: { tokens?: unknown; remaining?: unknown }): TokenPackPurchase {
  const remaining =
    typeof input.remaining === "number" && Number.isFinite(input.remaining) && input.remaining >= 0
      ? Math.floor(input.remaining)
      : null
  return { tokens: positiveInt(input.tokens), remaining }
}

export function purchaseHeadline(p: TokenPackPurchase): string {
  return p.tokens ? `${formatTokenCount(p.tokens)} AI tokens added` : "Your AI tokens were added"
}

/** Body copy. Always tells the customer they can continue; mentions the balance only when known. */
export function purchaseDetail(p: TokenPackPurchase): string {
  const balance =
    p.remaining !== null ? ` Your balance is now ${formatTokenCount(p.remaining)} AI tokens.` : ""
  return `Thank you. Your purchase went through.${balance} You can continue where you left off. Your work is still here, so run the action again whenever you are ready.`
}

export function buildPackBroadcast(p: TokenPackPurchase, now: number = Date.now()): TokenPackBroadcast {
  return { type: "token-pack-updated", at: now, tokens: p.tokens, remaining: p.remaining }
}

/** Parses a BroadcastChannel payload. Returns null for anything that is not a pack update. */
export function parsePackBroadcast(data: unknown): TokenPackPurchase | null {
  if (!data || typeof data !== "object") return null
  const d = data as Record<string, unknown>
  if (d.type !== "token-pack-updated") return null
  return normalizePurchase({ tokens: d.tokens, remaining: d.remaining })
}
