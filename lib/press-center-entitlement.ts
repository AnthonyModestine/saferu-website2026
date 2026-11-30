/**
 * SaferU Press Center subscription eligibility.
 *
 * Paid access requires a qualifying Press Center plan — not merely any
 * active/trialing Stripe subscription on the customer email.
 */
import type Stripe from "stripe"
import { isSubscriptionProductId } from "@/lib/checkout-plan"
import { SUBSCRIPTION_PRODUCTS } from "@/lib/products"

/** Metadata productId values stamped by SaferU Checkout (`app/actions/stripe.ts`). */
export const PRESS_CENTER_SUBSCRIPTION_PRODUCT_IDS = SUBSCRIPTION_PRODUCTS.map((p) => p.id)

/**
 * True when this Stripe subscription is a SaferU Press Center plan.
 *
 * Match order:
 * 1. `subscription.metadata.productId` ∈ { pio-tool-monthly, pio-tool-annual }
 * 2. Else a line-item recurring price whose unit_amount + interval matches
 *    `SUBSCRIPTION_PRODUCTS` ($99/month or $999/year).
 *
 * Explicitly rejects unrelated plans (including the legacy $30/month catalog
 * product) and one-time / non-recurring items.
 */
export function isQualifyingPressCenterSubscription(
  subscription: Pick<Stripe.Subscription, "metadata" | "items">
): boolean {
  const metaId = subscription.metadata?.productId?.trim()
  if (metaId && isSubscriptionProductId(metaId)) return true

  const items = subscription.items?.data
  if (!items?.length) return false

  for (const item of items) {
    const price = item.price
    if (!price || price.type === "one_time") continue
    const amount = price.unit_amount
    const interval = price.recurring?.interval
    if (amount == null || !interval) continue
    if (
      SUBSCRIPTION_PRODUCTS.some(
        (p) => p.priceInCents === amount && p.interval === interval
      )
    ) {
      return true
    }
  }
  return false
}
