"use client"

import { useCallback, useState } from "react"
import { startHostedCheckoutSession } from "@/app/actions/stripe"
import { saveCheckoutReturn, sanitizeReturnPath } from "@/lib/checkout-return"

/** Current Press Center location (path + query) — where the customer should land after checkout. */
export function currentReturnPath(): string {
  if (typeof window === "undefined") return "/pio-tool"
  return sanitizeReturnPath(`${window.location.pathname}${window.location.search}`)
}

/**
 * Starts hosted Stripe Checkout for a token pack.
 *
 * - Opens Stripe in a new tab when the browser allows it, so the work in the current tab
 *   (forms, drafts, generated output) is never lost. The origin tab refreshes its balance
 *   when the customer comes back.
 * - Falls back to same-tab redirect (popup blocked). The return path is passed to Stripe
 *   (success/cancel URLs) and also kept in sessionStorage as `pio_checkout_return`.
 */
export function useTokenPackCheckout(
  getReturnPath: () => string = currentReturnPath,
  getRequiredTokens?: () => number | null | undefined
) {
  const [loadingId, setLoadingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [openedInTab, setOpenedInTab] = useState(false)

  const buy = useCallback(
    async (productId: string) => {
      const returnPath = sanitizeReturnPath(getReturnPath())
      const requiredTokens = getRequiredTokens?.() ?? null
      setLoadingId(productId)
      setError(null)
      setOpenedInTab(false)
      saveCheckoutReturn(returnPath)

      // Must be opened synchronously inside the click handler or popup blockers intervene.
      let tab: Window | null = null
      try {
        tab = window.open("about:blank", "_blank")
      } catch {
        tab = null
      }
      const mode = tab ? "tab" : "page"

      try {
        const url = await startHostedCheckoutSession(productId, {
          successPath: returnPath,
          cancelPath: returnPath,
          mode,
          requiredTokens,
        })
        if (!url) throw new Error("missing checkout url")
        if (tab && !tab.closed) {
          tab.location.href = url
          setOpenedInTab(true)
          setLoadingId(null)
          return
        }
        window.location.href = url
      } catch (err) {
        try {
          tab?.close()
        } catch {
          // ignore
        }
        const msg = err instanceof Error ? err.message.trim() : ""
        setError(
          msg && !/stripe is not configured/i.test(msg)
            ? msg
            : "We couldn't start checkout. Please try again, or manage billing from your account page."
        )
        setLoadingId(null)
      }
    },
    [getReturnPath, getRequiredTokens]
  )

  const reset = useCallback(() => {
    setError(null)
    setOpenedInTab(false)
    setLoadingId(null)
  }, [])

  return { buy, loadingId, error, openedInTab, reset }
}
