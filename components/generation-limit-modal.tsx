"use client"

import Link from "next/link"
import { CheckCircle2, Loader2, RefreshCw, Zap } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { TOKEN_PACKS } from "@/lib/products"
import { MONTHLY_TOKEN_QUOTA } from "@/lib/pio-generations-constants"
import {
  TOKEN_CARRYOVER_COPY,
  formatMonthlyResetLabel,
  type TokenErrorInfo,
} from "@/lib/token-errors"
import { useTokenPackCheckout } from "@/lib/use-token-pack-checkout"
import {
  purchaseDetail,
  purchaseHeadline,
  type TokenPackPurchase,
} from "@/lib/token-pack-confirmation"

const POPULAR_PACK_ID = "generations-12"

export const TOKEN_PACK_OPTIONS = TOKEN_PACKS.map((p) => ({
  id: p.id,
  label: `${(p.tokens ?? 0).toLocaleString("en-US")} tokens`,
  price: `$${(p.priceInCents / 100).toFixed(0)}`,
  popular: p.id === POPULAR_PACK_ID,
}))

type CheckoutState = ReturnType<typeof useTokenPackCheckout>

function PackList({ checkout }: { checkout: CheckoutState }) {
  const { buy, loadingId } = checkout
  return (
    <div className="rounded-lg border border-border overflow-hidden divide-y divide-border">
      {TOKEN_PACK_OPTIONS.map((pack) => (
        <button
          key={pack.id}
          type="button"
          disabled={loadingId !== null}
          onClick={() => void buy(pack.id)}
          className={`w-full flex items-center justify-between px-5 py-3.5 transition-colors text-left disabled:opacity-60 ${
            pack.popular ? "bg-[#1470AF]/5 hover:bg-[#1470AF]/10" : "hover:bg-muted/50"
          }`}
        >
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-foreground">{pack.label}</span>
            {pack.popular && (
              <span className="text-[10px] font-semibold text-[#1470AF] bg-[#1470AF]/10 px-2 py-0.5 rounded-full">
                Most popular
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-foreground">{pack.price}</span>
            {loadingId === pack.id && (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
            )}
          </div>
        </button>
      ))}
    </div>
  )
}

function CheckoutFeedback({
  checkout,
  onRefresh,
}: {
  checkout: CheckoutState
  onRefresh?: () => void
}) {
  return (
    <>
      {checkout.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {checkout.error}
        </p>
      )}
      {checkout.openedInTab && (
        <div className="rounded-lg border border-[#1470AF]/30 bg-[#1470AF]/5 px-3 py-2 text-sm text-[#1a365d]">
          <p className="font-medium">Checkout opened in a new tab.</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Finish paying there, then come back to this tab — your work is exactly where you left
            it and your balance updates automatically.
          </p>
          {onRefresh && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2"
              onClick={onRefresh}
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              I&apos;ve paid — refresh balance
            </Button>
          )}
        </div>
      )}
    </>
  )
}

type PanelProps = {
  /** Shown above the pack list (e.g. dashboard banner heading). */
  title?: string
  /** Press Center path to return to after checkout (default: current page). */
  returnPath?: string
  onRefreshBalance?: () => void
  className?: string
}

/**
 * Inline pack picker for banners (e.g. Press Center hub). Same checkout + copy as the modal.
 */
export function TokenPackPurchasePanel({
  title = "You've used all your AI tokens",
  returnPath,
  onRefreshBalance,
  className = "",
}: PanelProps) {
  const checkout = useTokenPackCheckout(returnPath ? () => returnPath : undefined)
  return (
    <div className={`rounded-2xl border border-[#f2d48a] bg-[#fff8e8] p-4 ${className}`}>
      <p className="font-semibold text-[#0f1c3f]">{title}</p>
      <p className="mb-3 mt-1 text-xs text-[#64748b]">{TOKEN_CARRYOVER_COPY}</p>
      <div className="mb-3 overflow-hidden rounded-xl border border-[#f2d48a] bg-white">
        <PackList checkout={checkout} />
      </div>
      <CheckoutFeedback checkout={checkout} onRefresh={onRefreshBalance} />
    </div>
  )
}

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Structured error from the API (out vs insufficient). Defaults to "out". */
  info?: TokenErrorInfo | null
  /** Live balance (tokens remaining) from /api/pio/generations, if known. */
  remainingNow?: number | null
  /** Press Center path to return to after checkout (default: current page). */
  returnPath?: string
  onRefreshBalance?: () => void
  /** Set when a pack purchase was confirmed (from the checkout tab). Shows the confirmation. */
  purchase?: TokenPackPurchase | null
  /** Called when the customer dismisses the purchase confirmation. */
  onPurchaseDismiss?: () => void
}

export function GenerationLimitModal({
  open,
  onOpenChange,
  info,
  remainingNow,
  returnPath,
  onRefreshBalance,
  purchase,
  onPurchaseDismiss,
}: Props) {
  const kind = info?.kind ?? "out"
  const remaining = info?.remaining ?? remainingNow ?? undefined
  const required = info?.required
  const resetLabel = formatMonthlyResetLabel()

  const checkout = useTokenPackCheckout(
    returnPath ? () => returnPath : undefined,
    () => (typeof required === "number" && required > 0 ? required : null)
  )

  // Packs were bought and credited — tell the customer they can retry right now.
  const purchased =
    Boolean(purchase) ||
    (typeof remainingNow === "number" &&
      remainingNow > 0 &&
      (kind === "out" ||
        (kind === "insufficient" &&
          (typeof required !== "number" || remainingNow >= required))))

  function handleOpenChange(next: boolean) {
    if (!next) {
      checkout.reset()
      onPurchaseDismiss?.()
    }
    onOpenChange(next)
  }

  if (purchased) {
    const confirmed: TokenPackPurchase = {
      tokens: purchase?.tokens ?? null,
      remaining:
        purchase?.remaining ??
        (typeof remainingNow === "number" ? remainingNow : null),
    }
    return (
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-2 mb-1">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              <DialogTitle className="text-[#1a365d]">{purchaseHeadline(confirmed)}</DialogTitle>
            </div>
            <DialogDescription>{purchaseDetail(confirmed)}</DialogDescription>
          </DialogHeader>
          <Button
            className="mt-2 w-full bg-[#f2b233] text-[#1a365d] hover:bg-[#f2b233]/90 font-semibold"
            onClick={() => handleOpenChange(false)}
          >
            Continue
          </Button>
        </DialogContent>
      </Dialog>
    )
  }

  const isInsufficient = kind === "insufficient"
  const title = isInsufficient ? "Not enough AI tokens for this action" : "Out of AI Tokens"
  const description = isInsufficient
    ? typeof remaining === "number" && typeof required === "number"
      ? `This action needs about ${required.toLocaleString("en-US")} AI tokens, and you have ${remaining.toLocaleString("en-US")} remaining. Purchase a pack to continue — unused monthly and purchased tokens stay in your balance.`
      : info?.message ||
        "You do not have enough AI tokens for this action. Purchase a pack to continue."
    : `You've used all ${MONTHLY_TOKEN_QUOTA.toLocaleString("en-US")} AI tokens included this month. Purchase a pack to keep going — your work on this page stays right where it is.`

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2 mb-1">
            <Zap className="h-5 w-5 text-[#f2b233]" />
            <DialogTitle className="text-[#1a365d]">{title}</DialogTitle>
          </div>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {isInsufficient && typeof remaining === "number" && typeof required === "number" && (
          <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-muted/30 px-4 py-3 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">Remaining</p>
              <p className="font-semibold text-[#1a365d]">{remaining.toLocaleString("en-US")}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Required</p>
              <p className="font-semibold text-[#1a365d]">{required.toLocaleString("en-US")}</p>
            </div>
          </div>
        )}

        <div className="mt-2">
          <PackList checkout={checkout} />
        </div>

        <p className="text-xs text-muted-foreground">
          {TOKEN_CARRYOVER_COPY} Next monthly reset: {resetLabel}.
        </p>

        <CheckoutFeedback checkout={checkout} onRefresh={onRefreshBalance} />

        <div className="flex flex-col gap-2 sm:flex-row">
          <Button asChild variant="outline" className="flex-1">
            <Link href="/account">Billing &amp; usage</Link>
          </Button>
          <Button variant="ghost" className="flex-1" onClick={() => handleOpenChange(false)}>
            {isInsufficient ? "Back to my work" : "Not now"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
