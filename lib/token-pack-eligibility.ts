/**
 * Server-side eligibility for additional AI token pack purchases.
 *
 * Approved rule: active paid subscribers may buy packs when remaining === 0
 * or when remaining > 0 but below the tokens required for the requested AI action.
 * Unused monthly and purchased tokens are never wiped by a pack purchase.
 */
import { getIsPaidByEmail } from "@/lib/member-access"
import { getTokenStatus } from "@/lib/pio-generations"
import { isTokenPackProductId } from "@/lib/checkout-plan"

export type TokenPackEligibilityInput = {
  isPaidSubscriber: boolean
  remaining: number
  /** Tokens needed for the action that triggered purchase. Omit / null when remaining === 0. */
  requiredTokens?: number | null
}

export type TokenPackEligibilityResult =
  | { ok: true; reason: "exhausted" | "insufficient_for_action" }
  | { ok: false; reason: string }

export function evaluateTokenPackEligibility(
  input: TokenPackEligibilityInput
): TokenPackEligibilityResult {
  if (!input.isPaidSubscriber) {
    return {
      ok: false,
      reason: "Additional token packs are available to active Press Center subscribers only.",
    }
  }

  const remaining = Math.max(0, Math.floor(Number(input.remaining) || 0))
  if (remaining === 0) {
    return { ok: true, reason: "exhausted" }
  }

  const required =
    input.requiredTokens == null ? null : Math.max(0, Math.floor(Number(input.requiredTokens) || 0))

  if (required == null || !Number.isFinite(required) || required <= 0) {
    return {
      ok: false,
      reason:
        "Token packs can be purchased when your balance is zero, or when you do not have enough tokens for the action you requested.",
    }
  }

  if (remaining < required) {
    return { ok: true, reason: "insufficient_for_action" }
  }

  return {
    ok: false,
    reason: `You already have ${remaining.toLocaleString("en-US")} AI tokens — enough for this action. Generation does not require a pack purchase.`,
  }
}

/**
 * Throws when a token-pack checkout must not proceed.
 * Call only for TOKEN_PACK product IDs.
 */
export async function assertTokenPackPurchaseAllowed(
  email: string,
  requiredTokens?: number | null
): Promise<void> {
  const [isPaid, status] = await Promise.all([
    getIsPaidByEmail(email),
    getTokenStatus(email),
  ])
  const result = evaluateTokenPackEligibility({
    isPaidSubscriber: isPaid,
    remaining: status.remaining,
    requiredTokens,
  })
  if (!result.ok) {
    throw new Error(result.reason)
  }
}

export function assertIsTokenPackProductId(productId: string): void {
  if (!isTokenPackProductId(productId)) {
    throw new Error(`Not a token pack product: ${productId}`)
  }
}
