/**
 * Admin-only token adjustments that mutate the same balance tables
 * and append clearly labeled ledger rows.
 */
import "server-only"
import {
  atomicConsumeTokensDetailed,
  getAtomicTokenStatus,
} from "@/lib/pio-token-balances"
import { appendTokenLedger } from "@/lib/pio-token-ledger"
import { addTokenPack } from "@/lib/pio-generations"

export async function adminDebitTokens(params: {
  email: string
  amount: number
  description: string
  memberId?: string
}): Promise<{ success: boolean; error?: string; before?: number; after?: number }> {
  const email = params.email.trim().toLowerCase()
  const amount = Math.floor(params.amount)
  if (!email) return { success: false, error: "Email required" }
  if (!Number.isFinite(amount) || amount < 1) {
    return { success: false, error: "Amount must be a positive integer" }
  }

  const before = await getAtomicTokenStatus(email)
  const debit = await atomicConsumeTokensDetailed(email, amount)
  if (!debit.ok) {
    return {
      success: false,
      error: `Insufficient balance (available ${before.remaining.toLocaleString()})`,
      before: before.remaining,
    }
  }

  await appendTokenLedger({
    email,
    memberId: params.memberId,
    kind: "admin_debit",
    status: "adjusted",
    feature: "admin",
    action: "admin_simulated_exhaustion",
    description: params.description,
    tokensDelta: -amount,
    monthlyConsumed: debit.monthlyConsumed,
    packsConsumed: debit.packsConsumed,
    balanceBefore: debit.balanceBefore,
    balanceAfter: debit.balanceAfter,
    monthKey: debit.monthKey,
  })

  return { success: true, before: debit.balanceBefore, after: debit.balanceAfter }
}

export async function adminCreditTokens(params: {
  email: string
  amount: number
  description: string
  memberId?: string
}): Promise<{ success: boolean; error?: string }> {
  try {
    await addTokenPack(params.email, params.amount, {
      source: "admin_credit",
      description: params.description,
      memberId: params.memberId,
    })
    return { success: true }
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : "Credit failed" }
  }
}
