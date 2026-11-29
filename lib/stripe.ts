import "server-only"

import Stripe from "stripe"
import { getStripeSecretMode } from "@/lib/stripe-mode"

const key = process.env.STRIPE_SECRET_KEY
export const stripe: Stripe | null = key ? new Stripe(key) : null

/**
 * Commercial Preview isolation: refuse Checkout/portal when validation mode
 * is on but live Stripe keys are still configured.
 */
export function assertStripeSafeForEnvironment(): void {
  const validation =
    (process.env.SAFERU_COMMERCIAL_VALIDATION || "").trim() === "1" ||
    (process.env.SAFERU_COMMERCIAL_VALIDATION || "").trim().toLowerCase() === "true"
  if (!validation) return
  const mode = getStripeSecretMode()
  if (mode !== "test") {
    throw new Error(
      "Commercial validation environment requires Stripe test-mode keys (sk_test_…). Live keys are blocked."
    )
  }
}
