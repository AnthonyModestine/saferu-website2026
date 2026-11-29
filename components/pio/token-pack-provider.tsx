"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { CheckCircle2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { GenerationLimitModal } from "@/components/generation-limit-modal"
import {
  parsePackBroadcast,
  purchaseDetail,
  purchaseHeadline,
  type TokenPackPurchase,
} from "@/lib/token-pack-confirmation"
import { TOKEN_PACK_CHANNEL } from "@/lib/checkout-return"
import { parseTokenError, type TokenErrorInfo } from "@/lib/token-errors"
import { currentReturnPath } from "@/lib/use-token-pack-checkout"

export type TokenBalanceStatus = {
  used: number
  quota: number
  monthlyRemaining: number
  packs: number
  remaining: number
}

type TokenPackContextValue = {
  /** Latest balance from /api/pio/generations (null until loaded or when not subscribed). */
  status: TokenBalanceStatus | null
  refreshStatus: () => Promise<TokenBalanceStatus | null>
  /** Open the purchase / explanation modal. */
  openTokenPackModal: (info?: TokenErrorInfo | null) => void
  /**
   * Call with every AI API response that is not ok. Returns true when it was a token
   * exhaustion error and the modal was opened (caller should stop and keep its drafts).
   */
  handleTokenError: (status: number, data: unknown) => boolean
}

const noop: TokenPackContextValue = {
  status: null,
  refreshStatus: async () => null,
  openTokenPackModal: () => {},
  handleTokenError: () => false,
}

const TokenPackContext = createContext<TokenPackContextValue>(noop)

/** Reusable hook for every token-consuming tool. */
export function useTokenPackPurchase(): TokenPackContextValue {
  return useContext(TokenPackContext)
}

export function TokenPackProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<TokenBalanceStatus | null>(null)
  const [open, setOpen] = useState(false)
  const [info, setInfo] = useState<TokenErrorInfo | null>(null)
  const [returnPath, setReturnPath] = useState<string | undefined>(undefined)
  const [purchase, setPurchase] = useState<TokenPackPurchase | null>(null)
  const inflight = useRef<Promise<TokenBalanceStatus | null> | null>(null)

  const refreshStatus = useCallback(async (): Promise<TokenBalanceStatus | null> => {
    if (inflight.current) return inflight.current
    const p = (async () => {
      try {
        const res = await fetch("/api/pio/generations", { cache: "no-store" })
        if (!res.ok) return null
        const data = await res.json()
        if (typeof data?.remaining !== "number") return null
        const next: TokenBalanceStatus = {
          used: Number(data.used) || 0,
          quota: Number(data.quota) || 0,
          monthlyRemaining: Number(data.monthlyRemaining) || 0,
          packs: Number(data.packs) || 0,
          remaining: data.remaining,
        }
        setStatus(next)
        return next
      } catch {
        return null
      } finally {
        inflight.current = null
      }
    })()
    inflight.current = p
    return p
  }, [])

  // Balance is refetched on mount, whenever the tab regains focus (return from Stripe),
  // and when the checkout-success tab broadcasts a completed pack purchase.
  useEffect(() => {
    void refreshStatus()
    const onFocus = () => void refreshStatus()
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshStatus()
    }
    window.addEventListener("focus", onFocus)
    document.addEventListener("visibilitychange", onVisible)

    let channel: BroadcastChannel | null = null
    try {
      channel = new BroadcastChannel(TOKEN_PACK_CHANNEL)
      channel.onmessage = (event: MessageEvent) => {
        const confirmed = parsePackBroadcast(event.data)
        // The checkout-success page already shows its own confirmation; don't duplicate it there.
        const onResultPage = window.location.pathname.startsWith("/pio-tool/checkout-success")
        // Persistent (dismissible) confirmation: it must not vanish before it can be read.
        if (confirmed && !onResultPage) setPurchase(confirmed)
        void refreshStatus()
      }
    } catch {
      channel = null
    }
    return () => {
      window.removeEventListener("focus", onFocus)
      document.removeEventListener("visibilitychange", onVisible)
      channel?.close()
    }
  }, [refreshStatus])

  const openTokenPackModal = useCallback(
    (next?: TokenErrorInfo | null) => {
      const resolved: TokenErrorInfo = next ?? { kind: "out", message: "" }
      setInfo(resolved)
      setPurchase(null) // a new exhaustion error makes any earlier confirmation stale
      setReturnPath(currentReturnPath())
      setOpen(true)
      if (resolved.kind === "out") {
        // Server just told us the balance is exhausted — don't let a stale cached balance
        // make the modal think a purchase already completed.
        setStatus((prev) => (prev ? { ...prev, remaining: 0, monthlyRemaining: 0, packs: 0 } : prev))
      }
      void refreshStatus()
    },
    [refreshStatus]
  )

  const handleTokenError = useCallback(
    (httpStatus: number, data: unknown): boolean => {
      const parsed = parseTokenError(httpStatus, data)
      if (!parsed) return false
      openTokenPackModal(parsed)
      return true
    },
    [openTokenPackModal]
  )

  const value = useMemo<TokenPackContextValue>(
    () => ({ status, refreshStatus, openTokenPackModal, handleTokenError }),
    [status, refreshStatus, openTokenPackModal, handleTokenError]
  )

  return (
    <TokenPackContext.Provider value={value}>
      {children}
      {purchase && !open && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 w-[min(24rem,calc(100vw-2rem))] rounded-xl border border-emerald-200 bg-white p-4 shadow-lg"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-[#1a365d]">{purchaseHeadline(purchase)}</p>
              <p className="mt-1 text-sm text-muted-foreground">{purchaseDetail(purchase)}</p>
              <Button
                size="sm"
                className="mt-3 bg-[#f2b233] font-semibold text-[#1a365d] hover:bg-[#f2b233]/90"
                onClick={() => setPurchase(null)}
              >
                Continue
              </Button>
            </div>
            <button
              type="button"
              aria-label="Dismiss confirmation"
              className="rounded p-1 text-muted-foreground hover:bg-muted"
              onClick={() => setPurchase(null)}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
      <GenerationLimitModal
        open={open}
        onOpenChange={setOpen}
        info={info}
        remainingNow={status?.remaining ?? null}
        returnPath={returnPath}
        onRefreshBalance={() => void refreshStatus()}
        purchase={purchase}
        onPurchaseDismiss={() => setPurchase(null)}
      />
    </TokenPackContext.Provider>
  )
}
