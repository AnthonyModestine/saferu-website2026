/**
 * Return-path helpers for in-tool token pack checkout.
 * Pure + client-safe (no server-only imports) so they can be unit tested.
 */

export const CHECKOUT_RETURN_STORAGE_KEY = "pio_checkout_return"
export const TOKEN_PACK_CHANNEL = "saferu-token-pack"
export const DEFAULT_CHECKOUT_RETURN_PATH = "/pio-tool"

const MAX_RETURN_PATH_LENGTH = 600

/**
 * Only same-origin Press Center paths are allowed (prevents open redirects).
 * Returns `fallback` for anything else (absolute URLs, protocol-relative, backslashes, loops).
 */
export function sanitizeReturnPath(
  input: unknown,
  fallback: string = DEFAULT_CHECKOUT_RETURN_PATH
): string {
  if (typeof input !== "string") return fallback
  const raw = input.trim()
  if (!raw || raw.length > MAX_RETURN_PATH_LENGTH) return fallback
  if (!raw.startsWith("/")) return fallback
  if (raw.startsWith("//")) return fallback
  if (raw.includes("\\")) return fallback
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(raw)) return fallback

  const pathOnly = raw.split(/[?#]/)[0]
  if (pathOnly !== "/pio-tool" && !pathOnly.startsWith("/pio-tool/")) return fallback
  // Never bounce back into the checkout result page (redirect loop).
  if (pathOnly.replace(/\/+$/, "") === "/pio-tool/checkout-success") return fallback
  return raw
}

export type CheckoutMode = "tab" | "page"

export function sanitizeCheckoutMode(input: unknown): CheckoutMode {
  return input === "tab" ? "tab" : "page"
}

export function buildPackSuccessPath(opts: { returnPath: string; mode: CheckoutMode }): string {
  // {CHECKOUT_SESSION_ID} must stay un-encoded for Stripe to substitute it.
  return (
    `/pio-tool/checkout-success?session_id={CHECKOUT_SESSION_ID}&kind=pack` +
    `&mode=${opts.mode}&return=${encodeURIComponent(opts.returnPath)}`
  )
}

export function buildPackCancelPath(opts: { returnPath: string; mode: CheckoutMode }): string {
  return (
    `/pio-tool/checkout-success?cancelled=1&kind=pack` +
    `&mode=${opts.mode}&return=${encodeURIComponent(opts.returnPath)}`
  )
}

export function saveCheckoutReturn(path: string): void {
  if (typeof window === "undefined") return
  try {
    window.sessionStorage.setItem(CHECKOUT_RETURN_STORAGE_KEY, sanitizeReturnPath(path))
  } catch {
    // storage unavailable — query param remains the source of truth
  }
}

export function readStoredCheckoutReturn(): string | null {
  if (typeof window === "undefined") return null
  try {
    const v = window.sessionStorage.getItem(CHECKOUT_RETURN_STORAGE_KEY)
    return v ? sanitizeReturnPath(v, "") || null : null
  } catch {
    return null
  }
}

export function clearCheckoutReturn(): void {
  if (typeof window === "undefined") return
  try {
    window.sessionStorage.removeItem(CHECKOUT_RETURN_STORAGE_KEY)
  } catch {
    // ignore
  }
}

/** Query param wins; sessionStorage is the fallback; default is the Press Center hub. */
export function resolveCheckoutReturn(
  queryReturn: string | null | undefined,
  stored: string | null | undefined
): string {
  const fromQuery = sanitizeReturnPath(queryReturn, "")
  if (fromQuery) return fromQuery
  const fromStored = sanitizeReturnPath(stored, "")
  if (fromStored) return fromStored
  return DEFAULT_CHECKOUT_RETURN_PATH
}
