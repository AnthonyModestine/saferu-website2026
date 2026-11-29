/**
 * Shared helpers for subscription plan selection across pricing → auth → checkout.
 */

import { PRODUCTS, SUBSCRIPTION_PRODUCTS, TOKEN_PACKS } from "@/lib/products"

export const CHECKOUT_PLAN_IDS = SUBSCRIPTION_PRODUCTS.map((p) => p.id)

export function isCheckoutPlanId(value: string | null | undefined): value is string {
  if (!value) return false
  return CHECKOUT_PLAN_IDS.includes(value)
}

export function isSubscriptionProductId(productId: string): boolean {
  return SUBSCRIPTION_PRODUCTS.some((p) => p.id === productId)
}

export function isTokenPackProductId(productId: string): boolean {
  return TOKEN_PACKS.some((p) => p.id === productId)
}

export function isKnownProductId(productId: string): boolean {
  return PRODUCTS.some((p) => p.id === productId)
}

/** Path to resume checkout after auth (relative, for returnUrl). */
export function checkoutResumePath(planId: string): string {
  const plan = isCheckoutPlanId(planId) ? planId : "pio-tool-monthly"
  return `/pricing?checkout=${encodeURIComponent(plan)}`
}

export function signupHrefForPlan(planId: string): string {
  const resume = checkoutResumePath(planId)
  const params = new URLSearchParams({
    plan: isCheckoutPlanId(planId) ? planId : "pio-tool-monthly",
    returnUrl: resume,
    pressCenter: "1",
  })
  return `/sign-up?${params.toString()}`
}

export function signInHrefForPlan(planId: string): string {
  const resume = checkoutResumePath(planId)
  return `/sign-in?returnUrl=${encodeURIComponent(resume)}`
}
