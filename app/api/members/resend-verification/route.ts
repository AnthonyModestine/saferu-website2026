import { NextResponse } from "next/server"
import { getMemberSession } from "@/lib/member-session"
import { getFreeMemberByEmail } from "@/lib/members-store"
import { createEmailVerificationToken } from "@/lib/email-verification-tokens"
import { sendEmailVerificationEmail } from "@/lib/send-reset-email"
import { getAppBaseUrl } from "@/lib/app-url"
import { checkAuthRateLimit, getClientIp } from "@/lib/auth-rate-limit"
import { isMemberEmailVerified } from "@/lib/email-verification"

const GENERIC_OK = {
  ok: true,
  message: "If your account needs verification, we sent a new email.",
}

/**
 * Resend verification email.
 * - When signed in: uses session email (no enumeration of other accounts).
 * - When signed out with body.email: always returns generic success (anti-enumeration).
 */
export async function POST(request: Request) {
  const ip = getClientIp(request)
  if (!(await checkAuthRateLimit(`resend-verify:${ip}`, 5, 60 * 60 * 1000))) {
    return NextResponse.json({ error: "Too many requests. Please try again later." }, { status: 429 })
  }

  try {
    const session = await getMemberSession()
    const body = await request.json().catch(() => ({}))
    const bodyEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : ""
    const email = (session?.email || bodyEmail).trim().toLowerCase()

    if (!email) {
      // Signed-out without email — still generic to avoid probing.
      return NextResponse.json(GENERIC_OK)
    }

    if (!(await checkAuthRateLimit(`resend-verify-email:${email}`, 5, 60 * 60 * 1000))) {
      return NextResponse.json(GENERIC_OK)
    }

    const member = await getFreeMemberByEmail(email)
    if (!member) {
      return NextResponse.json(GENERIC_OK)
    }

    if (await isMemberEmailVerified(email)) {
      return NextResponse.json({
        ok: true,
        message: "Your email is already verified.",
        alreadyVerified: true,
      })
    }

    const token = await createEmailVerificationToken(email)
    let appUrl: string
    try {
      appUrl = getAppBaseUrl()
    } catch {
      console.error("[resend-verification] NEXT_PUBLIC_APP_URL missing")
      return NextResponse.json(GENERIC_OK)
    }
    const verifyLink = `${appUrl}/verify-email?token=${encodeURIComponent(token)}`
    const sent = await sendEmailVerificationEmail(email, verifyLink)
    if (!sent.ok) {
      console.error("[resend-verification] send failed:", sent.error)
      // Signed-in members must see real failures (not a false "sent" success).
      // Signed-out probes with body.email stay generic to avoid account enumeration.
      if (session?.email) {
        return NextResponse.json(
          {
            ok: false,
            error: sent.error || "Verification email could not be sent. Please try again shortly.",
          },
          { status: 502 }
        )
      }
      return NextResponse.json(GENERIC_OK)
    }

    if (session?.email) {
      return NextResponse.json({
        ok: true,
        message: "Verification email sent. Check your inbox (and spam folder).",
        sent: true,
      })
    }
    return NextResponse.json(GENERIC_OK)
  } catch {
    return NextResponse.json(GENERIC_OK)
  }
}
