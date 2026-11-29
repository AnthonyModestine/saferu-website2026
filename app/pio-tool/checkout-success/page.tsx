"use client"

import { Suspense, useEffect, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { Check, Loader2, AlertCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  TOKEN_PACK_CHANNEL,
  clearCheckoutReturn,
  readStoredCheckoutReturn,
  resolveCheckoutReturn,
} from "@/lib/checkout-return"
import {
  buildPackBroadcast,
  normalizePurchase,
  purchaseDetail,
  purchaseHeadline,
  type TokenPackPurchase,
} from "@/lib/token-pack-confirmation"

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function notifyTokenPackChange(purchase: TokenPackPurchase) {
  try {
    const channel = new BroadcastChannel(TOKEN_PACK_CHANNEL)
    channel.postMessage(buildPackBroadcast(purchase))
    channel.close()
  } catch {
    // BroadcastChannel unavailable — origin tab still refreshes on focus.
  }
}

/**
 * Read-only wait for the Stripe webhook to credit the pack (never debits/credits).
 * Returns the latest balance seen (null if it could not be read).
 */
async function waitForPackCredit(): Promise<number | null> {
  let last: number | null = null
  for (let i = 0; i < 8; i++) {
    try {
      const res = await fetch("/api/pio/generations", { cache: "no-store" })
      if (res.ok) {
        const data = await res.json().catch(() => ({}))
        if (typeof data?.remaining === "number") {
          last = data.remaining
          if (data.remaining > 0) return last
        }
      }
    } catch {
      // keep trying briefly
    }
    await sleep(1000)
  }
  return last
}

/** Tokens in the pack this Stripe session bought. The API only answers for the owning member. */
type PackSessionCheck =
  | { kind: "ok"; tokens: number | null }
  | { kind: "unauthorized" }
  | { kind: "mismatch" }
  | { kind: "unavailable" }

async function fetchPurchasedTokens(sessionId: string): Promise<PackSessionCheck> {
  try {
    const res = await fetch(`/api/stripe/checkout-session?session_id=${encodeURIComponent(sessionId)}`, {
      cache: "no-store",
    })
    if (res.status === 401) return { kind: "unauthorized" }
    if (res.status === 404 || res.status === 400) return { kind: "mismatch" }
    if (!res.ok) return { kind: "unavailable" }
    const data = await res.json().catch(() => ({}))
    return { kind: "ok", tokens: normalizePurchase({ tokens: data?.tokens }).tokens }
  } catch {
    return { kind: "unavailable" }
  }
}

/**
 * Public page — does not display Stripe/customer PII.
 * Checkout verification requires a matching authenticated member session
 * (/api/stripe/checkout-session enforces session + email match).
 *
 * Token packs: ?kind=pack&return=<path>&mode=tab|page
 *  - cancelled=1 → go back to the tool without paying
 *  - mode=tab → Stripe ran in a second tab; origin tab keeps the draft, this tab offers a
 *    way back / closes itself
 */
function CheckoutSuccessContent() {
  const searchParams = useSearchParams()
  const sessionId = searchParams.get("session_id")?.trim() ?? ""
  const cancelled = searchParams.get("cancelled") === "1"
  const isPack = searchParams.get("kind") === "pack"
  const mode = searchParams.get("mode") === "tab" ? "tab" : "page"
  const queryReturn = searchParams.get("return")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [needsSignIn, setNeedsSignIn] = useState(false)
  const [done, setDone] = useState<null | "paid" | "cancelled">(null)
  const [returnTarget, setReturnTarget] = useState("/pio-tool")
  const [purchase, setPurchase] = useState<TokenPackPurchase>({ tokens: null, remaining: null })

  useEffect(() => {
    const target = resolveCheckoutReturn(queryReturn, readStoredCheckoutReturn())
    setReturnTarget(target)

    if (cancelled) {
      clearCheckoutReturn()
      if (mode === "tab") {
        setDone("cancelled")
        setLoading(false)
        try {
          window.setTimeout(() => window.close(), 800)
        } catch {
          // user can use the button
        }
      } else {
        window.location.replace(target)
      }
      return
    }

    if (!sessionId) {
      setError("Missing checkout session.")
      setLoading(false)
      return
    }

    let cancelledEffect = false

    async function finishPack() {
      const [remaining, check] = await Promise.all([
        waitForPackCredit(),
        fetchPurchasedTokens(sessionId),
      ])
      if (cancelledEffect) return
      // Never claim tokens were added for a checkout that does not belong to this member.
      if (check.kind === "unauthorized") {
        setNeedsSignIn(true)
        setError("Please sign in to confirm your payment.")
        setLoading(false)
        return
      }
      if (check.kind === "mismatch") {
        setError(
          "We could not match this checkout to your account. Sign in with the email used at checkout, or contact support if you were charged."
        )
        setLoading(false)
        return
      }
      const confirmed = normalizePurchase({
        tokens: check.kind === "ok" ? check.tokens : null,
        remaining,
      })
      notifyTokenPackChange(confirmed)
      clearCheckoutReturn()
      // Never auto-redirect or auto-close: the customer must be able to read the confirmation
      // (tokens purchased, that they can continue) and leave with an explicit click.
      setPurchase(confirmed)
      setDone("paid")
      setLoading(false)
    }

    async function load() {
      try {
        const sessionRes = await fetch("/api/auth/session")
        const sessionData = await sessionRes.json().catch(() => ({}))
        const member = sessionData?.member

        if (!member) {
          if (!cancelledEffect) {
            setNeedsSignIn(true)
            setError(
              "Payment may have completed. Sign in with the same email you used at checkout to open Press Center."
            )
          }
          return
        }

        if (member.paid) {
          if (isPack) {
            await finishPack()
            return
          }
          if (!cancelledEffect) window.location.replace("/pio-tool")
          return
        }

        // Confirm this checkout belongs to the signed-in member (API returns no PII to others).
        const res = await fetch(
          `/api/stripe/checkout-session?session_id=${encodeURIComponent(sessionId)}`
        )
        if (res.status === 401) {
          if (!cancelledEffect) {
            setNeedsSignIn(true)
            setError("Please sign in to confirm your payment.")
          }
          return
        }
        if (res.status === 404) {
          if (!cancelledEffect) {
            setError(
              "We could not match this checkout to your account. Sign in with the email used at checkout, or contact support if you were charged."
            )
          }
          return
        }
        if (!res.ok) {
          if (!cancelledEffect) setError("Could not verify your payment.")
          return
        }

        // Successful match — token packs credit via webhook; subscriptions flip paid shortly.
        // Re-check session once; otherwise ask user to open Press Center / wait briefly.
        const again = await fetch("/api/auth/session")
        const againData = await again.json().catch(() => ({}))
        if (!cancelledEffect && againData?.member?.paid) {
          if (isPack) {
            await finishPack()
            return
          }
          window.location.replace("/pio-tool")
          return
        }

        if (!cancelledEffect) {
          setError(
            "Payment received. If Press Center is not unlocked yet, wait a moment and refresh, or open Press Center from your account."
          )
        }
      } catch {
        if (!cancelledEffect) {
          setError("Something went wrong. Please contact support if you were charged.")
        }
      } finally {
        if (!cancelledEffect) setLoading(false)
      }
    }

    load()
    return () => {
      cancelledEffect = true
    }
  }, [sessionId, cancelled, isPack, mode, queryReturn])

  if (loading) {
    return (
      <div role="status" aria-live="polite" className="flex flex-col items-center justify-center min-h-[50vh] gap-4">
        <Loader2 className="h-8 w-8 animate-spin text-[#1470AF]" />
        <p className="text-sm text-muted-foreground">
          {cancelled ? "Taking you back…" : isPack ? "Adding your tokens…" : "Confirming your payment…"}
        </p>
      </div>
    )
  }

  if (done) {
    return (
      <Card className="mx-auto max-w-lg" data-testid="checkout-confirmation">
        <CardContent className="pt-8 pb-8 text-center space-y-4">
          <div role="status" aria-live="polite" aria-atomic="true" className="space-y-4">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-100">
              <Check className="h-7 w-7 text-green-600" />
            </div>
            <h1 className="text-xl font-bold text-[#1a365d]">
              {done === "paid" ? purchaseHeadline(purchase) : "Checkout cancelled"}
            </h1>
            <p className="text-sm text-muted-foreground">
              {done === "paid"
                ? mode === "tab"
                  ? `${purchaseDetail(purchase)} Your original tab already has your work and the updated balance, so you can close this tab.`
                  : purchaseDetail(purchase)
                : "No charge was made. You can close this tab and keep working in your original tab."}
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
            {mode === "tab" && (
              <Button
                variant="outline"
                onClick={() => {
                  try {
                    window.close()
                  } catch {
                    // fall through
                  }
                }}
              >
                Close this tab
              </Button>
            )}
            <Button asChild className="bg-[#f2b233] text-[#1a365d] hover:bg-[#f2b233]/90 font-semibold">
              <Link href={returnTarget}>
                {done === "paid" && mode === "page" ? "Continue to your tool" : "Return to your tool"}
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  if (error) {
    return (
      <Card className="mx-auto max-w-lg border-amber-200" data-testid="checkout-status-message">
        <CardContent className="pt-8 pb-8 text-center space-y-4" role="status" aria-live="polite">
          {needsSignIn ? (
            <>
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-100">
                <Check className="h-7 w-7 text-green-600" />
              </div>
              <h1 className="text-xl font-bold text-[#1a365d]">Almost there</h1>
              <p className="text-sm text-muted-foreground">{error}</p>
              <Button asChild className="bg-[#f2b233] text-[#1a365d] hover:bg-[#f2b233]/90 font-semibold">
                <Link
                  href={`/sign-in?returnUrl=${encodeURIComponent(
                    `/pio-tool/checkout-success?${searchParams.toString()}`
                  )}`}
                >
                  Sign in
                </Link>
              </Button>
            </>
          ) : (
            <>
              <AlertCircle className="mx-auto h-10 w-10 text-amber-600" />
              <h1 className="text-xl font-bold text-[#1a365d]">Checkout status</h1>
              <p className="text-sm text-muted-foreground">{error}</p>
              <Button asChild variant="outline">
                <Link href={isPack ? returnTarget : "/pio-tool"}>
                  {isPack ? "Return to your tool" : "Back to Press Center"}
                </Link>
              </Button>
            </>
          )}
        </CardContent>
      </Card>
    )
  }

  return null
}

export default function CheckoutSuccessPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col items-center justify-center min-h-[50vh] gap-4">
          <Loader2 className="h-8 w-8 animate-spin text-[#1470AF]" />
          <p className="text-sm text-muted-foreground">Loading…</p>
        </div>
      }
    >
      <CheckoutSuccessContent />
    </Suspense>
  )
}
