import { NextResponse } from "next/server"
import { OUT_OF_TOKENS_MESSAGE } from "@/lib/pio-generations"
import { tokensOrEstimate } from "@/lib/openai-usage"
import {
  getAtomicTokenStatus,
  releaseReservation,
  reserveTokens,
  settleReservation,
} from "@/lib/pio-token-balances"
import type { TokenUsageContext } from "@/lib/pio-token-ledger-types"
import { buildTokenErrorPayload } from "@/lib/token-errors"

/** Generic exhaustion response (no balance details). Prefer tokenShortfallResponse. */
export function outOfTokensResponse() {
  return NextResponse.json(
    { error: OUT_OF_TOKENS_MESSAGE, code: "OUT_OF_TOKENS", remaining: 0 },
    { status: 403 }
  )
}

/**
 * 403 with structured code so the UI can branch:
 * - remaining === 0 → OUT_OF_TOKENS (OUT_OF_TOKENS_MESSAGE, packs offered)
 * - 0 < remaining < required → INSUFFICIENT_TOKENS (explains remaining vs needed)
 */
export function tokenShortfallResponse(remaining: number, required: number) {
  return NextResponse.json(buildTokenErrorPayload(remaining, required), { status: 403 })
}

/**
 * Atomically reserve an estimate before calling the AI provider.
 * Concurrent requests with insufficient combined balance: only one reserve succeeds.
 * Free actions (estimate <= 0) return a no-op reservation and never debit.
 */
export async function reserveAiTokens(
  email: string,
  estimate: number,
  usage?: TokenUsageContext | null
): Promise<
  | { ok: true; reservationId: string; reserved: number }
  | { ok: false; response: NextResponse }
> {
  if (Math.floor(estimate) <= 0) {
    const result = await reserveTokens(email, 0, usage)
    return {
      ok: true,
      reservationId: result.ok ? result.reservationId : `noop_${crypto.randomUUID()}`,
      reserved: 0,
    }
  }
  const amount = tokensOrEstimate(null, estimate)
  const result = await reserveTokens(email, amount, usage)
  if (!result.ok) {
    try {
      const status = await getAtomicTokenStatus(email)
      return { ok: false, response: tokenShortfallResponse(status.remaining, amount) }
    } catch {
      return { ok: false, response: outOfTokensResponse() }
    }
  }
  return {
    ok: true,
    reservationId: result.reservationId,
    reserved: result.reserved,
  }
}

/** Refund reserved tokens after a failed AI generation. */
export async function abandonAiTokens(
  email: string,
  reservationId: string,
  reserved: number
): Promise<void> {
  await releaseReservation(email, reservationId, reserved)
}

/** Finalize after success; adjust for actual vs reserved usage. Free (reserved 0) never charges. */
export async function settleAiTokens(
  email: string,
  reservationId: string,
  reserved: number,
  actual: number | undefined | null
): Promise<{ amount: number }> {
  if (reserved <= 0) return { amount: 0 }
  const amount = tokensOrEstimate(actual, reserved)
  return settleReservation(email, reservationId, reserved, amount)
}

/** @deprecated Prefer reserveAiTokens — kept for transitional call sites. */
export async function rejectIfOutOfTokens(email: string): Promise<NextResponse | null> {
  const { getTokenStatus } = await import("@/lib/pio-generations")
  const status = await getTokenStatus(email)
  if (status.remaining === 0) return outOfTokensResponse()
  return null
}

/**
 * @deprecated Prefer reserveAiTokens + settleAiTokens.
 * Direct debit after generation (still atomic consume).
 */
export async function debitAiTokens(
  email: string,
  actual: number | undefined | null,
  estimate: number
): Promise<{ ok: boolean; amount: number }> {
  const amount = tokensOrEstimate(actual, estimate)
  const { consumeTokens } = await import("@/lib/pio-generations")
  const ok = await consumeTokens(email, amount)
  return { ok, amount }
}
