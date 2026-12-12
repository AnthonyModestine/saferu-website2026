/**
 * Shared auth query helpers — preserve checkout/return context across sign-in ↔ sign-up.
 */

import { sanitizeReturnUrl } from "@/lib/safe-redirect"
import { isCheckoutPlanId } from "@/lib/checkout-plan"

export type AuthQueryParams = {
  returnUrl?: string | null
  plan?: string | null
  pressCenter?: string | boolean | null
  email?: string | null
}

export function isPressCenterFlag(value: string | boolean | null | undefined): boolean {
  return value === true || value === "1" || value === "true"
}

/** True when the visitor is creating an account in order to check out (not free-only). */
export function isPaidCheckoutIntent(params: AuthQueryParams): boolean {
  if (isCheckoutPlanId(params.plan)) return true
  const returnUrl = sanitizeReturnUrl(params.returnUrl, "")
  if (!returnUrl) return false
  if (returnUrl.includes("checkout=")) return true
  if (returnUrl.startsWith("/pio-tool/subscribe")) return true
  return false
}

export function buildAuthHref(
  target: "sign-in" | "sign-up",
  params: AuthQueryParams,
  fallbackReturnUrl = "/"
): string {
  const qs = new URLSearchParams()
  const returnUrl = sanitizeReturnUrl(params.returnUrl, fallbackReturnUrl)
  if (returnUrl) qs.set("returnUrl", returnUrl)
  if (isCheckoutPlanId(params.plan)) qs.set("plan", params.plan!)
  if (isPressCenterFlag(params.pressCenter) || isCheckoutPlanId(params.plan)) {
    qs.set("pressCenter", "1")
  }
  const email = params.email?.trim()
  if (email) qs.set("email", email)
  const query = qs.toString()
  return query ? `/${target}?${query}` : `/${target}`
}

/** Short human label for where auth will send the member next. */
export function describeReturnDestination(returnUrl: string | null | undefined): string | null {
  const path = sanitizeReturnUrl(returnUrl, "")
  if (!path || path === "/") return null
  if (path.startsWith("/whats-new")) return "What's New"
  if (path.startsWith("/pio-tool/subscribe") || path.includes("checkout=")) {
    return "Press Center checkout"
  }
  if (path.startsWith("/pio-tool")) return "Press Center"
  if (path.startsWith("/pricing")) return "Pricing"
  if (path.startsWith("/templates") || path.startsWith("/crime-prevention") || path.startsWith("/fire-prevention") || path.startsWith("/weather-preparedness") || path.startsWith("/natural-disaster") || path.startsWith("/community-awareness")) {
    return "the Content Library"
  }
  if (path.startsWith("/account")) return "your account"
  if (path.startsWith("/verify-email")) return null
  return "where you left off"
}
