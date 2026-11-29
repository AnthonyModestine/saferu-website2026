import { NextResponse } from "next/server"
import { addFreeMember } from "@/lib/members-store"
import { recordEvent } from "@/lib/metrics"
import { checkAuthRateLimit, getClientIp } from "@/lib/auth-rate-limit"
import { isDepartmentType } from "@/lib/department-types"
import { createEmailVerificationToken } from "@/lib/email-verification-tokens"
import { sendEmailVerificationEmail } from "@/lib/send-reset-email"
import { getAppBaseUrl } from "@/lib/app-url"

export async function POST(request: Request) {
  // 5 signups per IP per hour to prevent account farming
  const ip = getClientIp(request)
  if (!(await checkAuthRateLimit(`signup:${ip}`, 5, 60 * 60 * 1000))) {
    return NextResponse.json({ error: "Too many signup attempts. Please try again later." }, { status: 429 })
  }

  try {
    const body = await request.json()
    const email = typeof body.email === "string" ? body.email.trim().slice(0, 200) : ""
    const firstName = typeof body.firstName === "string" ? body.firstName.trim().slice(0, 100) : ""
    const lastName = typeof body.lastName === "string" ? body.lastName.trim().slice(0, 100) : ""
    const agency = typeof body.agency === "string" ? body.agency.trim().slice(0, 200) : undefined
    const departmentTypeRaw =
      typeof body.departmentType === "string" ? body.departmentType.trim() : ""
    const departmentOther =
      typeof body.departmentOther === "string" ? body.departmentOther.trim().slice(0, 200) : undefined
    const password = typeof body.password === "string" ? body.password : undefined

    if (!email) {
      return NextResponse.json({ error: "Email is required" }, { status: 400 })
    }
    if (!password || password.length < 8) {
      return NextResponse.json({ error: "Password is required (min 8 characters)" }, { status: 400 })
    }
    if (password.length > 128) {
      return NextResponse.json({ error: "Password too long" }, { status: 400 })
    }
    if (!departmentTypeRaw || !isDepartmentType(departmentTypeRaw)) {
      return NextResponse.json({ error: "Department type is required" }, { status: 400 })
    }
    if (departmentTypeRaw === "other" && !departmentOther) {
      return NextResponse.json({ error: "Please describe your department" }, { status: 400 })
    }

    const name = [firstName, lastName].filter(Boolean).join(" ") || email
    const result = await addFreeMember({
      email,
      name,
      agency,
      departmentType: departmentTypeRaw,
      departmentOther,
      password,
    })

    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }

    // Send verification email (do not fail signup if email delivery fails — account still exists).
    let verificationEmailSent = false
    let verificationEmailError: string | undefined
    try {
      const token = await createEmailVerificationToken(email.trim().toLowerCase())
      const appUrl = getAppBaseUrl()
      const verifyLink = `${appUrl}/verify-email?token=${encodeURIComponent(token)}`
      const sent = await sendEmailVerificationEmail(email.trim().toLowerCase(), verifyLink)
      verificationEmailSent = sent.ok
      if (!sent.ok) {
        verificationEmailError = sent.error || "Verification email could not be sent."
        console.error("[signup] verification email failed:", sent.error)
      }
    } catch (err) {
      verificationEmailError = err instanceof Error ? err.message : "Verification email could not be sent."
      console.error("[signup] verification email error:", verificationEmailError)
    }

    recordEvent({ event: "signup" })
    return NextResponse.json(
      {
        ok: true,
        id: result.id,
        emailVerificationRequired: true,
        verificationEmailSent,
        ...(verificationEmailSent ? {} : { verificationEmailError }),
      },
      { status: 201 }
    )
  } catch {
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 })
  }
}
