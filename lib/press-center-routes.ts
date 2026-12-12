import { buildAuthHref } from "@/lib/auth-query"
import { normalizeCheckoutPlanId } from "@/lib/checkout-plan"

export const PRESS_CENTER_PATH = "/pio-tool"
export const PRESS_CENTER_CHECKOUT_PATH = "/pio-tool/subscribe?checkout=1"

/** Paid-intent sign-up → account, then checkout. */
export function pressCenterSignUpUrl(planId = "pio-tool-monthly"): string {
  const id = normalizeCheckoutPlanId(planId)
  const resume = `${PRESS_CENTER_CHECKOUT_PATH}&plan=${encodeURIComponent(id)}`
  return buildAuthHref("sign-up", {
    plan: id,
    returnUrl: resume,
    pressCenter: true,
  })
}

/** Free account that returns to the Press Center preview. */
export function pressCenterFreeSignUpUrl(): string {
  return buildAuthHref("sign-up", {
    returnUrl: PRESS_CENTER_PATH,
  })
}

export function pressCenterSignInUrl(returnPath: string = PRESS_CENTER_PATH): string {
  return buildAuthHref("sign-in", {
    returnUrl: returnPath,
  })
}
