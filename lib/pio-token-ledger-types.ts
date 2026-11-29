/** Shared token ledger types (safe for client imports). */

export type TokenLedgerStatus =
  | "held"
  | "completed"
  | "failed"
  | "refunded"
  | "adjusted"

export type TokenLedgerKind =
  | "ai_reserve"
  | "ai_settle"
  | "ai_refund"
  | "pack_purchase"
  | "admin_credit"
  | "admin_debit"
  | "monthly_renewal"

export type TokenLedgerFeature =
  | "graphic_studio"
  | "press_center"
  | "post_generator"
  | "events"
  | "holiday"
  | "translate"
  | "local_ideas"
  | "customize_message"
  | "billing"
  | "admin"
  | "unknown"

export type TokenUsageContext = {
  feature: TokenLedgerFeature
  action: string
  /** Safe support description — never include full prompts or secrets. */
  description?: string
  memberId?: string
  projectTitle?: string
}

export type TokenLedgerEntry = {
  id: string
  createdAt: number
  email: string
  memberId: string | null
  kind: TokenLedgerKind
  status: TokenLedgerStatus
  feature: TokenLedgerFeature
  action: string
  description: string | null
  projectTitle: string | null
  tokensDelta: number
  monthlyConsumed: number
  packsConsumed: number
  balanceBefore: number
  balanceAfter: number
  reservationId: string | null
  monthKey: string
}

export type TokenLedgerSummary = {
  totalConsumed: number
  lifetimeConsumed: number
  periodConsumed: number
  byFeature: Record<string, number>
  packPurchases: number
  adminAdjustments: number
  current: {
    used: number
    quota: number
    monthlyRemaining: number
    packs: number
    remaining: number
  }
}
