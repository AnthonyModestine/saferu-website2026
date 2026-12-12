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

export function normalizeCheckoutPlanId(planId: string | null | undefined): string {
  return isCheckoutPlanId(planId) ? planId : "pio-tool-monthly"
}

/** Human-readable plan details for paid-intent auth pages. */
export function describeCheckoutPlan(planId: string | null | undefined): {
  id: string
  name: string
  priceLabel: string
  intervalLabel: string
  summary: string
} {
  const id = normalizeCheckoutPlanId(planId)
  const product = PRODUCTS.find((p) => p.id === id) ?? SUBSCRIPTION_PRODUCTS[0]!
  const dollars = (product.priceInCents / 100).toFixed(product.priceInCents % 100 === 0 ? 0 : 2)
  const intervalLabel = product.interval === "year" ? "year" : "month"
  return {
    id,
    name: product.interval === "year" ? "Press Center (Annual)" : "Press Center",
    priceLabel: `$${dollars}`,
    intervalLabel,
    summary: `$${dollars}/${intervalLabel}`,
  }
}

export function signupHrefForPlan(planId: string): string {
  const id = normalizeCheckoutPlanId(planId)
  const params = new URLSearchParams({
    plan: id,
    returnUrl: checkoutResumePath(id),
    pressCenter: "1",
  })
  return `/sign-up?${params.toString()}`
}

export function signInHrefForPlan(planId: string): string {
  const id = normalizeCheckoutPlanId(planId)
  const params = new URLSearchParams({
    plan: id,
    returnUrl: checkoutResumePath(id),
    pressCenter: "1",
  })
  return `/sign-in?${params.toString()}`
}
