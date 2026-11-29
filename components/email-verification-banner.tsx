"use client"

import { useState } from "react"
import Link from "next/link"
import { useMemberSession } from "@/lib/use-member-session"
import { Button } from "@/components/ui/button"

/** Shown when a signed-in member has not verified email ownership. */
export function EmailVerificationBanner() {
  const { member, isLoading } = useMemberSession()
  const [msg, setMsg] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

  if (isLoading || !member || member.emailVerified !== false) return null

  const resend = async () => {
    setSending(true)
    setMsg(null)
    try {
      const res = await fetch("/api/members/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.ok === false) {
        setMsg(data.error || "Email could not be sent. Please try again shortly.")
        return
      }
      setMsg(data.message || "Verification email sent. Check your inbox (and spam folder).")
    } catch {
      setMsg("Email could not be sent. Please try again shortly.")
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
      <div className="mx-auto flex max-w-5xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p>
          Please verify your email before purchasing a subscription or using Press Center AI tools.{" "}
          <Link href="/verify-email" className="font-medium underline underline-offset-2">
            Verification help
          </Link>
        </p>
        <div className="flex items-center gap-2">
          {msg && <span className="text-xs text-amber-800">{msg}</span>}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="border-amber-300 bg-white"
            disabled={sending}
            onClick={resend}
          >
            {sending ? "Sending…" : "Resend email"}
          </Button>
        </div>
      </div>
    </div>
  )
}
