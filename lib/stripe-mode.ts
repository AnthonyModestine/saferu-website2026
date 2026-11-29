/**
 * Detect Stripe credential mode without exposing secret values.
 */

export type StripeKeyMode = "live" | "test" | "unset" | "unknown"

function modeFromKey(value: string | undefined | null): StripeKeyMode {
  const v = (value || "").trim()
  if (!v) return "unset"
  if (v.startsWith("sk_live") || v.startsWith("pk_live") || v.startsWith("rk_live")) return "live"
  if (v.startsWith("sk_test") || v.startsWith("pk_test") || v.startsWith("rk_test")) return "test"
  return "unknown"
}

/** Server-side Stripe secret key mode (never returns the key). */
export function getStripeSecretMode(): StripeKeyMode {
  return modeFromKey(process.env.STRIPE_SECRET_KEY)
}

/** Publishable key mode (safe to show in admin diagnostics). */
export function getStripePublishableMode(): StripeKeyMode {
  return modeFromKey(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY)
}

export function getStripeModeSummary(): {
  secret: StripeKeyMode
  publishable: StripeKeyMode
  webhookSecretConfigured: boolean
  consistent: boolean
} {
  const secret = getStripeSecretMode()
  const publishable = getStripePublishableMode()
  const webhookSecretConfigured = Boolean(process.env.STRIPE_WEBHOOK_SECRET?.trim())
  const consistent =
    secret === "unset" ||
    publishable === "unset" ||
    secret === publishable ||
    secret === "unknown" ||
    publishable === "unknown"
  return { secret, publishable, webhookSecretConfigured, consistent }
}
