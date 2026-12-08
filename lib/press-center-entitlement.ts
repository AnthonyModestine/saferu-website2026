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
 * Volunteer agency pricing (50% off). Ops may apply a coupon so invoice totals are
 * $49.50/mo or $499.50/yr while the catalog Price stays $99/$999 — metadata.productId
 * must still qualify. These amounts also cover a dedicated volunteer Price if used.
 */
export const VOLUNTEER_PRESS_CENTER_AMOUNTS: ReadonlyArray<{
  priceInCents: number
  interval: "month" | "year"
}> = [
  { priceInCents: 4950, interval: "month" },
  { priceInCents: 49950, interval: "year" },
]

function amountMatchesPressCenter(
  amount: number,
  interval: string
): boolean {
  if (
    SUBSCRIPTION_PRODUCTS.some(
      (p) => p.priceInCents === amount && p.interval === interval
    )
  ) {
    return true
  }
  return VOLUNTEER_PRESS_CENTER_AMOUNTS.some(
    (p) => p.priceInCents === amount && p.interval === interval
  )
}

/**
 * True when this Stripe subscription is a SaferU Press Center plan.
 *
 * Match order:
 * 1. `subscription.metadata.productId` ∈ { pio-tool-monthly, pio-tool-annual }
 *    (couponed volunteer renewals at $49.50 keep entitlement via productId)
 * 2. Else a line-item recurring price whose unit_amount + interval matches
 *    standard ($99/month, $999/year) or volunteer ($49.50/month, $499.50/year).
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
    if (amountMatchesPressCenter(amount, interval)) return true
  }
  return false
}
