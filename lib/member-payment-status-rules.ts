export type MemberPaymentStatus = "active" | "trial" | "past" | "never"

/** Prefer a live subscription over a trial, and a trial over a canceled one. */
export function preferSubscriptionStatus(current: string, next: string): string {
  const rank = (status: string) => (status === "active" ? 3 : status === "trialing" ? 2 : 1)
  return rank(next) > rank(current) ? next : current
}

export interface MemberPaymentInfo {
  status: MemberPaymentStatus
  subscriptionStatus: string | null
}

export function derivePaymentStatus(input: {
  subscriptionStatus: string | null
  hasSuccessfulCharge: boolean
  hasAnySubscription: boolean
}): MemberPaymentStatus {
  if (input.subscriptionStatus === "active") return "active"
  if (input.subscriptionStatus === "trialing") return "trial"
  if (input.hasSuccessfulCharge || input.hasAnySubscription) return "past"
  return "never"
}

export function paymentStatusLabel(status: MemberPaymentStatus): string {
  switch (status) {
    case "active":
      return "Currently paying"
    case "trial":
      return "On a trial"
    case "past":
      return "Paid (past)"
    case "never":
      return "Never paid"
  }
}

export function accessLabel(
  paymentStatus: MemberPaymentStatus,
  subscriptionStatus: string | null
): string {
  if (paymentStatus === "active") return "Press Center Subscriber"
  if (paymentStatus === "trial") return "Press Center trial"
  if (paymentStatus === "past") {
    if (subscriptionStatus && subscriptionStatus !== "active") {
      return `Lapsed (${subscriptionStatus})`
    }
    return "Paid in the past"
  }
  return "Free"
}
