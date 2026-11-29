"use client"

import { useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Checkout } from "@/components/checkout"
import { useMemberSession } from "@/lib/use-member-session"
import { signInHrefForPlan, signupHrefForPlan } from "@/lib/checkout-plan"

export function CheckoutModal({
  label = "Get Press Center",
  className,
  productId = "pio-tool-monthly",
  autoOpen = false,
}: {
  label?: string
  className?: string
  productId?: string
  /** Open the embedded checkout dialog once the member is verified (e.g. after auth return). */
  autoOpen?: boolean
}) {
  const { member, isLoading } = useMemberSession()
  const [open, setOpen] = useState(() => Boolean(autoOpen))
  const isAnnual = productId === "pio-tool-annual"
  const btnClass =
    className ?? "w-full mt-8 py-6 text-base font-semibold bg-[#1470AF] text-white hover:bg-[#1470AF]/90"

  if (isLoading) {
    return (
      <Button size="lg" className={btnClass} disabled>
        Loading…
      </Button>
    )
  }

  if (!member) {
    return (
      <div className="w-full space-y-3">
        <Button asChild size="lg" className={btnClass}>
          <Link href={signupHrefForPlan(productId)}>{label}</Link>
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          Already have an account?{" "}
          <Link href={signInHrefForPlan(productId)} className="font-medium text-[#1470AF] hover:underline">
            Sign in
          </Link>{" "}
          to continue with this plan.
        </p>
      </div>
    )
  }

  if (member.emailVerified === false) {
    const verifyHref = `/verify-email?returnUrl=${encodeURIComponent(`/pricing?checkout=${encodeURIComponent(productId)}`)}`
    return (
      <div className="w-full space-y-3">
        <Button asChild size="lg" className={btnClass}>
          <Link href={verifyHref}>Verify email to subscribe</Link>
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          Confirm your email, then we&apos;ll bring you back to complete {isAnnual ? "annual" : "monthly"} checkout.
        </p>
      </div>
    )
  }

  if (member.paid) {
    return (
      <Button asChild size="lg" className={btnClass}>
        <Link href="/pio-tool">Open Press Center</Link>
      </Button>
    )
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="lg" className={btnClass}>
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold text-[#1a365d]">
            {isAnnual
              ? "Subscribe to Press Center — $999/year"
              : "Subscribe to Press Center — $99/month"}
          </DialogTitle>
        </DialogHeader>
        <Checkout productId={productId} />
      </DialogContent>
    </Dialog>
  )
}
