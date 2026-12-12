"use client"

import { Suspense, useEffect, useState } from "react"
import Link from "next/link"
import Image from "next/image"
import { useSearchParams } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PasswordInput } from "@/components/ui/password-input"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { FormErrorBanner, FieldError } from "@/components/form-messages"
import {
  validateSignupFields,
  hasSignupErrors,
  mapSignupApiError,
  invalidFieldClass,
  type SignupFieldErrors,
} from "@/lib/signup-validation"
import { cn } from "@/lib/utils"
import { Check } from "lucide-react"
import { DepartmentTypeFields } from "@/components/department-type-fields"
import { FREE_MEMBER_BENEFITS, SIGNUP_PLACEHOLDER_CLASS } from "@/lib/signup-form-copy"
import { useSignupPlaceholders } from "@/hooks/use-signup-placeholders"
import { sanitizeReturnUrl } from "@/lib/safe-redirect"
import {
  buildAuthHref,
  describeReturnDestination,
  isPaidCheckoutIntent,
  isPressCenterFlag,
} from "@/lib/auth-query"
import { describeCheckoutPlan, isCheckoutPlanId } from "@/lib/checkout-plan"

function SignUpForm() {
  const searchParams = useSearchParams()
  const prefillEmail = searchParams.get("email")?.trim() ?? ""
  const returnUrl = sanitizeReturnUrl(searchParams.get("returnUrl"), "/")
  const planParam = searchParams.get("plan")
  const forPressCenter = isPressCenterFlag(searchParams.get("pressCenter"))
  const paidIntent = isPaidCheckoutIntent({
    plan: planParam,
    returnUrl,
    pressCenter: forPressCenter,
  })
  const plan = paidIntent ? describeCheckoutPlan(planParam) : null
  const returnDestination = describeReturnDestination(returnUrl)
  const [success, setSuccess] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<SignupFieldErrors>({})
  const [loading, setLoading] = useState(false)
  const [departmentType, setDepartmentType] = useState("")
  const [departmentOther, setDepartmentOther] = useState("")
  const { inputProps, hide } = useSignupPlaceholders()

  useEffect(() => {
    if (prefillEmail) hide("email")
  }, [prefillEmail, hide])

  const signInHref = buildAuthHref(
    "sign-in",
    {
      email: prefillEmail || undefined,
      returnUrl,
      plan: isCheckoutPlanId(planParam) ? planParam : undefined,
      pressCenter: forPressCenter || paidIntent,
    },
    "/"
  )

  const clearFieldError = (field: keyof SignupFieldErrors) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev
      const next = { ...prev }
      delete next[field]
      return next
    })
  }

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setFieldErrors({})
    const form = e.currentTarget
    const email = (form.querySelector("#email") as HTMLInputElement)?.value?.trim() ?? ""
    const firstName = (form.querySelector("#firstName") as HTMLInputElement)?.value?.trim()
    const lastName = (form.querySelector("#lastName") as HTMLInputElement)?.value?.trim()
    const agency = (form.querySelector("#agency") as HTMLInputElement)?.value?.trim()
    const password = (form.querySelector("#password") as HTMLInputElement)?.value ?? ""

    const validationErrors = validateSignupFields({
      email,
      password,
      departmentType,
      departmentOther,
    })
    if (hasSignupErrors(validationErrors)) {
      setFieldErrors(validationErrors)
      return
    }

    setLoading(true)
    try {
      const res = await fetch("/api/members/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          firstName,
          lastName,
          agency,
          departmentType,
          departmentOther: departmentType === "other" ? departmentOther : undefined,
          password,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setFieldErrors(mapSignupApiError(data.error || "Sign up failed"))
        return
      }
      const loginRes = await fetch("/api/members/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      })
      if (loginRes.ok) {
        // New accounts must verify email before purchase / AI; keep session for resend.
        const emailSent = data.verificationEmailSent === true ? "1" : "0"
        window.location.href = `/verify-email?registered=1&emailSent=${emailSent}&returnUrl=${encodeURIComponent(returnUrl)}`
        return
      }
      setSuccess(true)
    } catch {
      setFieldErrors({ form: "Something went wrong. Please try again." })
    } finally {
      setLoading(false)
    }
  }

  if (success) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-[#f0f4f8] to-[#dae6f0] px-4 py-12">
        <Card className="w-full max-w-md text-center">
          <CardContent className="pt-8 pb-8">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-100">
              <Check className="h-7 w-7 text-green-600" />
            </div>
            <h2 className="mt-4 text-xl font-semibold text-[#1a365d]">You&apos;re a member</h2>
            <p className="mt-2 text-muted-foreground">
              {paidIntent
                ? "Next, continue to secure checkout to activate Press Center."
                : returnDestination
                  ? `Continue to ${returnDestination}.`
                  : "Start exploring What's New and our free content library."}
            </p>
            <Button asChild className="mt-6 bg-[#1470AF] text-white hover:bg-[#1470AF]/90">
              <Link href={paidIntent ? returnUrl || "/pricing" : returnUrl || "/"}>
                {paidIntent
                  ? "Continue to checkout"
                  : returnDestination
                    ? `Go to ${returnDestination}`
                    : "Go to SaferU"}
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-[#f0f4f8] to-[#dae6f0] px-4 py-12">
      <Card className="w-full max-w-lg shadow-lg border-[#1470AF]/10">
        <CardHeader className="text-center pb-4">
          <Link href="/" className="mx-auto mb-4 flex items-center justify-center">
            <Image
              src="/images/saferu-logo.png"
              alt="SaferU"
              width={180}
              height={52}
              className="h-13 w-auto"
              style={{ filter: "brightness(0.4) contrast(1.2)" }}
            />
          </Link>
          {paidIntent && plan ? (
            <>
              <CardTitle className="mt-4 text-left text-xl font-bold leading-snug text-[#1a365d] sm:text-2xl">
                Create your account to subscribe
              </CardTitle>
              <CardDescription className="text-left text-base leading-relaxed text-muted-foreground pt-3">
                You&apos;re starting {plan.name} at {plan.summary}. After you create your account,
                the next step is secure Stripe checkout — you won&apos;t be charged until you complete
                payment.
              </CardDescription>
              <div className="mt-5 rounded-xl border border-[#1470AF]/20 bg-[#1470AF]/5 px-4 py-3 text-left">
                <p className="text-sm font-semibold text-[#1a365d]">{plan.name}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {plan.priceLabel}/{plan.intervalLabel} · billed via Stripe after account creation
                </p>
              </div>
            </>
          ) : (
            <>
              <CardTitle className="mt-4 text-left text-xl font-bold leading-snug text-[#1a365d] sm:text-2xl">
                Join SaferU — free safety content for your agency.
              </CardTitle>
              <CardDescription className="text-left text-base leading-relaxed text-muted-foreground pt-3">
                Ready-to-share graphics and captions for public safety teams.
              </CardDescription>
              <ul className="mt-5 space-y-2.5 text-left">
                {FREE_MEMBER_BENEFITS.map((benefit) => (
                  <li key={benefit} className="flex items-start gap-2.5 text-sm text-muted-foreground">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-green-600" />
                    <span>{benefit}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </CardHeader>
        <CardContent className="space-y-4 border-t pt-6">
          <div className="text-center">
            <h2 className="text-xl font-bold text-[#1a365d]">
              {paidIntent ? "Create your account" : "Create Your Free Account"}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {paidIntent
                ? "Next step after this form: review and pay securely at checkout."
                : returnDestination
                  ? `After you create your account, we'll take you to ${returnDestination}.`
                  : "Join today and start posting in minutes."}
            </p>
          </div>

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <FormErrorBanner message={fieldErrors.form} />
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="firstName">First Name</Label>
                <Input id="firstName" {...inputProps("firstName", "John")} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="lastName">Last Name</Label>
                <Input id="lastName" {...inputProps("lastName", "Smith")} />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="agency">Agency Name</Label>
              <Input id="agency" {...inputProps("agency", "Metro Police Department")} />
            </div>
            <DepartmentTypeFields
              departmentType={departmentType}
              departmentOther={departmentOther}
              onDepartmentTypeChange={setDepartmentType}
              onDepartmentOtherChange={setDepartmentOther}
              departmentTypeError={fieldErrors.departmentType}
              departmentOtherError={fieldErrors.departmentOther}
              onClearDepartmentTypeError={() => clearFieldError("departmentType")}
              onClearDepartmentOtherError={() => clearFieldError("departmentOther")}
              onDepartmentOtherFocus={() => hide("departmentOther")}
            />
            <div className="space-y-2">
              <Label htmlFor="email">Work Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                aria-invalid={Boolean(fieldErrors.email)}
                defaultValue={prefillEmail}
                {...inputProps("email", "you@agency.gov", {
                  onChange: () => clearFieldError("email"),
                  className: fieldErrors.email ? invalidFieldClass : undefined,
                })}
              />
              <FieldError message={fieldErrors.email} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password (min 8 characters)</Label>
              <PasswordInput
                id="password"
                autoComplete="new-password"
                aria-invalid={Boolean(fieldErrors.password)}
                placeholder={inputProps("password", "Create a password").placeholder}
                onFocus={() => hide("password")}
                onChange={() => {
                  hide("password")
                  clearFieldError("password")
                }}
                className={cn(
                  SIGNUP_PLACEHOLDER_CLASS,
                  fieldErrors.password && invalidFieldClass
                )}
              />
              <FieldError message={fieldErrors.password} />
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              By creating an account, you agree to SaferU&apos;s{" "}
              <Link href="/terms" className="font-medium text-primary hover:underline">
                Terms of Service
              </Link>{" "}
              and{" "}
              <Link href="/privacy" className="font-medium text-primary hover:underline">
                Privacy Policy
              </Link>
              .
            </p>
            <Button
              type="submit"
              className="w-full bg-[#f2b233] text-[#1a365d] hover:bg-[#e5a52e] font-bold text-base py-6 shadow-md"
              disabled={loading}
            >
              {loading
                ? "Creating your account…"
                : paidIntent
                  ? "Create account & continue to checkout"
                  : "Create Your Free Account"}
            </Button>
          </form>
          <div className="text-center text-sm text-muted-foreground">
            Already have an account?{" "}
            <Link href={signInHref} className="text-primary font-medium hover:underline">
              Sign in
            </Link>
          </div>
          {!paidIntent && (
            <p className="text-xs text-center text-muted-foreground">
              Need press releases & video requests?{" "}
              <Link href="/pio-tool" className="text-primary hover:underline">
                Explore Press Center
              </Link>
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

export default function SignUpPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center text-muted-foreground">
          Loading…
        </div>
      }
    >
      <SignUpForm />
    </Suspense>
  )
}
