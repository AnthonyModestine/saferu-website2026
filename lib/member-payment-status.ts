/**
 * Stripe-backed payment status lookup for admin members and analytics.
 */

import { stripe } from "@/lib/stripe"
import { stripeListAll } from "@/lib/stripe-list-all"
import { getFreeMembers } from "@/lib/members-store"
import {
  derivePaymentStatus,
  preferSubscriptionStatus,
  type MemberPaymentInfo,
  type MemberPaymentStatus,
} from "@/lib/member-payment-status-rules"

export {
  accessLabel,
  derivePaymentStatus,
  paymentStatusLabel,
  preferSubscriptionStatus,
  type MemberPaymentInfo,
  type MemberPaymentStatus,
} from "@/lib/member-payment-status-rules"

/** Email (lowercase) → payment status for all registered members. */
export async function getMemberPaymentStatusMap(): Promise<Map<string, MemberPaymentInfo>> {
  const map = new Map<string, MemberPaymentInfo>()
  const freeMembers = await getFreeMembers()
  for (const m of freeMembers) {
    map.set(m.email.toLowerCase(), { status: "never", subscriptionStatus: null })
  }

  const stripeClient = stripe
  if (!stripeClient) return map

  const subsByCustomer = new Map<string, { status: string; hadAny: boolean }>()
  const subscriptionRows = await stripeListAll((params) =>
    stripeClient.subscriptions.list({ status: "all", ...params })
  )
  for (const sub of subscriptionRows) {
    if (sub.customer && typeof sub.customer === "string") {
      const existing = subsByCustomer.get(sub.customer)
      if (!existing) {
        subsByCustomer.set(sub.customer, { status: sub.status, hadAny: true })
      } else {
        existing.hadAny = true
        existing.status = preferSubscriptionStatus(existing.status, sub.status)
      }
    }
  }

  const paidCustomerIds = new Set<string>()
  const chargeRows = await stripeListAll((params) => stripeClient.charges.list(params))
  for (const charge of chargeRows) {
    if (charge.customer && typeof charge.customer === "string" && charge.paid) {
      paidCustomerIds.add(charge.customer)
    }
  }

  const customerRows = await stripeListAll((params) => stripeClient.customers.list(params))
  for (const c of customerRows) {
    if (!c.email) continue
    const email = c.email.toLowerCase()
    const sub = subsByCustomer.get(c.id)
    const hasSuccessfulCharge = paidCustomerIds.has(c.id)
    const hasAnySubscription = sub?.hadAny ?? false
    map.set(email, {
      status: derivePaymentStatus({
        subscriptionStatus: sub?.status ?? null,
        hasSuccessfulCharge,
        hasAnySubscription,
      }),
      subscriptionStatus: sub?.status ?? null,
    })
  }

  return map
}

export function lookupPaymentStatus(
  email: string | undefined | null,
  statusMap: Map<string, MemberPaymentInfo>
): MemberPaymentStatus | "anonymous" {
  if (!email?.trim()) return "anonymous"
  return statusMap.get(email.trim().toLowerCase())?.status ?? "never"
}
