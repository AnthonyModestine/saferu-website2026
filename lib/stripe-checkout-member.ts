/**
 * Resolve an authenticated, verified member to a Stripe Customer and
 * refuse duplicate Press Center subscriptions.
 */
import "server-only"
import type Stripe from "stripe"
import { stripe } from "@/lib/stripe"
import { getMemberSession } from "@/lib/member-session"
import { isMemberEmailVerified } from "@/lib/email-verification"
import { isQualifyingPressCenterSubscription } from "@/lib/press-center-entitlement"

export type CheckoutMember = {
  memberId: string
  email: string
  name?: string
}

export async function requireVerifiedCheckoutMember(): Promise<CheckoutMember> {
  const session = await getMemberSession()
  if (!session?.email?.trim() || !session.memberId?.trim()) {
    throw new Error("Sign in required before checkout.")
  }
  const email = session.email.trim().toLowerCase()
  if (!(await isMemberEmailVerified(email))) {
    throw new Error("Please verify your email before purchasing.")
  }
  return {
    memberId: session.memberId,
    email,
    name: session.name,
  }
}

export async function getOrCreateStripeCustomerForMember(
  member: CheckoutMember
): Promise<Stripe.Customer> {
  if (!stripe) throw new Error("Stripe is not configured. Set STRIPE_SECRET_KEY.")

  const listed = await stripe.customers.list({ email: member.email, limit: 10 })
  const matched =
    listed.data.find((c) => c.metadata?.memberId === member.memberId) || listed.data[0]

  if (matched) {
    const needsMeta =
      matched.metadata?.memberId !== member.memberId ||
      matched.metadata?.saferu_member_email !== member.email
    if (needsMeta) {
      return stripe.customers.update(matched.id, {
        metadata: {
          ...matched.metadata,
          memberId: member.memberId,
          saferu_member_email: member.email,
        },
        ...(member.name && !matched.name ? { name: member.name } : {}),
      })
    }
    return matched
  }

  return stripe.customers.create({
    email: member.email,
    name: member.name || undefined,
    metadata: {
      memberId: member.memberId,
      saferu_member_email: member.email,
    },
  })
}

/** Block a second SaferU Press Center subscription for the same Stripe customer. */
export async function assertNoActivePressCenterSubscription(
  customerId: string
): Promise<void> {
  if (!stripe) throw new Error("Stripe is not configured. Set STRIPE_SECRET_KEY.")

  for (const status of ["active", "trialing"] as const) {
    const subs = await stripe.subscriptions.list({
      customer: customerId,
      status,
      limit: 20,
    })
    if (subs.data.some((s) => isQualifyingPressCenterSubscription(s))) {
      throw new Error(
        "You already have an active Press Center subscription. Open Press Center or Manage Billing."
      )
    }
  }
}
