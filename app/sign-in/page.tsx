"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import Image from "next/image"
import { useSearchParams } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PasswordInput } from "@/components/ui/password-input"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { sanitizeReturnUrl } from "@/lib/safe-redirect"
import {
  buildAuthHref,
  describeReturnDestination,
  isPaidCheckoutIntent,
  isPressCenterFlag,
} from "@/lib/auth-query"
import { describeCheckoutPlan, isCheckoutPlanId } from "@/lib/checkout-plan"

function SignInForm() {
  const searchParams = useSearchParams()
  const returnUrl = sanitizeReturnUrl(searchParams.get("returnUrl"))
  const prefillEmail = searchParams.get("email")?.trim() ?? ""
  const planParam = searchParams.get("plan")
  const forPressCenter = isPressCenterFlag(searchParams.get("pressCenter"))
  const paidIntent = isPaidCheckoutIntent({
    plan: planParam,
    returnUrl,
    pressCenter: forPressCenter,
  })
  const plan = paidIntent ? describeCheckoutPlan(planParam) : null
  const returnDestination = describeReturnDestination(returnUrl)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const signUpHref = buildAuthHref(
    "sign-up",
    {
      email: prefillEmail || undefined,
      returnUrl,
      plan: isCheckoutPlanId(planParam) ? planParam : undefined,
      pressCenter: forPressCenter || paidIntent,
    },
    "/"
  )

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError(null)
    const form = e.currentTarget
    const email = (form.querySelector("#email") as HTMLInputElement)?.value?.trim()
    const password = (form.querySelector("#password") as HTMLInputElement)?.value ?? ""
    if (!email && !password) {
      setError("Email and password are required")
      return
    }
    if (!email) {
      setError("Email is required")
      return
    }
    if (!password) {
      setError("Password is required")
      return
    }
    setLoading(true)
    try {
      const res = await fetch("/api/members/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error ?? "Invalid email or password")
        return
      }
      window.location.href = returnUrl
    } catch {
      setError("Something went wrong. Please try again.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-[#f0f4f8] to-[#dae6f0] px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <Link href="/" className="mx-auto mb-4 block">
            <Image
              src="/images/saferu-logo.png"
              alt="SaferU"
              width={160}
              height={45}
              className="h-12 w-auto"
              style={{ filter: "brightness(0.4) contrast(1.2)" }}
            />
          </Link>
          <CardTitle className="text-2xl font-bold text-[#1a365d]">Welcome Back</CardTitle>
          <CardDescription>
            {paidIntent && plan
              ? `Sign in to continue to ${plan.name} checkout (${plan.summary}).`
              : returnDestination
                ? `Sign in to continue to ${returnDestination}.`
                : "Sign in to access your account"}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {error && (
              <p className="rounded-lg bg-destructive/10 p-2 text-sm text-destructive">{error}</p>
            )}
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                placeholder="you@agency.gov"
                className="placeholder:text-muted-foreground/60"
                autoComplete="email"
                defaultValue={prefillEmail}
              />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Password</Label>
                <Link href="/forgot-password" className="text-sm text-primary hover:underline">
                  Forgot password?
                </Link>
              </div>
              <PasswordInput
                id="password"
                placeholder="Enter your password"
                className="placeholder:text-muted-foreground/60"
                autoComplete="current-password"
              />
            </div>
            <Button
              type="submit"
              className="w-full bg-[#1a365d] text-white hover:bg-[#1a365d]/90"
              disabled={loading}
            >
              {loading ? "Signing in…" : "Sign In"}
            </Button>
          </form>
          <div className="text-center text-sm text-muted-foreground">
            {"Don't have an account? "}
            <Link href={signUpHref} className="text-primary font-medium hover:underline">
              {paidIntent ? "Create an account" : "Sign up for free"}
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

export default function SignInPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Loading…</div>}>
      <SignInForm />
    </Suspense>
  )
}
