"use server"

import type Stripe from "stripe"
import { stripe } from "@/lib/stripe"
import { LOCAL_PREVIEW_MEMBER } from "@/lib/local-preview"
import { isLocalPreviewServer } from "@/lib/local-preview-server"
import { isQualifyingPressCenterSubscription } from "@/lib/press-center-entitlement"

/**
 * True when this email has a current SaferU Press Center subscription entitlement.
 *
 * Counts as paid:
 * - Local development preview (localhost + NODE_ENV=development)
 * - Stripe subscription status `active` or `trialing` that qualifies as Press Center
 *   (`metadata.productId` pio-tool-monthly/annual, $99/mo / $999/yr, or volunteer
 *   $49.50/mo / $499.50/yr — couponed renewals keep productId)
 *
 * Does NOT count as paid:
 * - Unrelated Stripe subscriptions (including legacy $30/month catalog)
 * - Historic one-time charges (including token packs)
 * - Canceled / unpaid / incomplete / past_due subscriptions alone
 */
export async function getIsPaidByEmail(email: string): Promise<boolean> {
  if (await isLocalPreviewServer()) {
    const normalizedPreview = email?.trim()?.toLowerCase()
    if (!normalizedPreview || normalizedPreview === LOCAL_PREVIEW_MEMBER.email) return true
  }

  const normalized = email?.trim()?.toLowerCase()
  if (!normalized || !stripe) return false
  try {
    const customers = await stripe.customers.list({ email: normalized, limit: 1 })
    const customer = customers.data[0]
    if (!customer) return false

    return await customerHasQualifyingPressCenterSubscription(customer.id)
  } catch {
    return false
  }
}

async function customerHasQualifyingPressCenterSubscription(
  customerId: string
): Promise<boolean> {
  if (!stripe) return false
  for (const status of ["active", "trialing"] as const) {
    const listed = await stripe.subscriptions.list({
      customer: customerId,
      status,
      limit: 20,
    })
    if (listed.data.some((s) => isQualifyingPressCenterSubscription(s as Stripe.Subscription))) {
      return true
    }
  }
  return false
}
