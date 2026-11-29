"use client"

import { Suspense, useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"
import Link from "next/link"
import Image from "next/image"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Check, Loader2 } from "lucide-react"
import { sanitizeReturnUrl } from "@/lib/safe-redirect"

function VerifyEmailForm() {
  const searchParams = useSearchParams()
  const token = searchParams.get("token")
  const justRegistered = searchParams.get("registered") === "1"
  const emailSendFailed = justRegistered && searchParams.get("emailSent") === "0"
  const continueHref = sanitizeReturnUrl(searchParams.get("returnUrl"), "/pio-tool")
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">(
    token ? "loading" : "idle"
  )
  const [error, setError] = useState<string | null>(null)
  const [resendMsg, setResendMsg] = useState<string | null>(
    emailSendFailed
      ? "Account created, but the verification email could not be sent. Use Resend below."
      : null
  )
  const [resending, setResending] = useState(false)

  useEffect(() => {
    if (!token) return
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch("/api/members/verify-email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        })
        const data = await res.json().catch(() => ({}))
        if (cancelled) return
        if (!res.ok) {
          setStatus("error")
          setError(data.error || "Verification link is invalid or expired.")
          return
        }
        setStatus("success")
      } catch {
        if (!cancelled) {
          setStatus("error")
          setError("Something went wrong. Please try again.")
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [token])

  const resend = async () => {
    setResending(true)
    setResendMsg(null)
    try {
      const res = await fetch("/api/members/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.ok === false) {
        setResendMsg(data.error || "Email could not be sent. Please try again shortly.")
        return
      }
      setResendMsg(data.message || "Verification email sent. Check your inbox (and spam folder).")
    } catch {
      setResendMsg("Email could not be sent. Please try again shortly.")
    } finally {
      setResending(false)
    }
  }

  if (status === "success") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-[#f0f4f8] to-[#dae6f0] px-4 py-12">
        <Card className="w-full max-w-md text-center">
          <CardContent className="pt-8 pb-8">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-100">
              <Check className="h-7 w-7 text-green-600" />
            </div>
            <h1 className="mt-4 text-2xl font-bold text-[#1a365d]">Email verified</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Your email is confirmed. You can purchase a subscription and use Press Center.
            </p>
            <Button asChild className="mt-6 w-full bg-[#1470AF] text-white hover:bg-[#1470AF]/90">
              <Link href={continueHref}>
                {continueHref.includes("checkout=") || continueHref.includes("/pricing")
                  ? "Continue to checkout"
                  : "Continue to Press Center"}
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-[#f0f4f8] to-[#dae6f0] px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <Link href="/" className="mx-auto mb-4">
            <Image
              src="/images/saferu-logo.png"
              alt="SaferU"
              width={160}
              height={45}
              className="h-12 w-auto"
            />
          </Link>
          <CardTitle className="text-2xl font-bold text-[#1a365d]">Verify your email</CardTitle>
          <CardDescription>
            {status === "loading"
              ? "Confirming your verification link…"
              : justRegistered
                ? "Account created. Check your inbox for a verification link before purchasing or using Press Center AI tools."
                : "Check your inbox for a SaferU verification link, or request a new one while signed in."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {status === "loading" && (
            <div className="flex justify-center py-4">
              <Loader2 className="h-8 w-8 animate-spin text-[#1470AF]" />
            </div>
          )}
          {error && <p className="text-sm text-red-600 text-center">{error}</p>}
          {resendMsg && <p className="text-sm text-muted-foreground text-center">{resendMsg}</p>}
          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={resending || status === "loading"}
            onClick={resend}
          >
            {resending ? "Sending…" : "Resend verification email"}
          </Button>
          <Button asChild className="w-full bg-[#1470AF] text-white hover:bg-[#1470AF]/90">
            <Link href="/sign-in">Sign in</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-[#f0f4f8] to-[#dae6f0]">
          <Loader2 className="h-8 w-8 animate-spin text-[#1470AF]" />
        </div>
      }
    >
      <VerifyEmailForm />
    </Suspense>
  )
}
