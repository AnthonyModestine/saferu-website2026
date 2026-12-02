import { NextResponse } from "next/server"
import { consumeEmailVerificationToken } from "@/lib/email-verification-tokens"
import { markMemberEmailVerified, getFreeMemberByEmail } from "@/lib/members-store"
import { createMemberSession } from "@/lib/member-session"
import { checkAuthRateLimit, getClientIp } from "@/lib/auth-rate-limit"

export async function POST(request: Request) {
  const ip = getClientIp(request)
  if (!(await checkAuthRateLimit(`verify-email:${ip}`, 20, 60 * 60 * 1000))) {
    return NextResponse.json({ error: "Too many attempts. Please try again later." }, { status: 429 })
  }

  try {
    const body = await request.json().catch(() => ({}))
    const token = typeof body.token === "string" ? body.token.trim() : ""
    if (!token) {
      return NextResponse.json({ error: "Verification link is invalid or expired." }, { status: 400 })
    }

    const email = await consumeEmailVerificationToken(token)
    if (!email) {
      return NextResponse.json({ error: "Verification link is invalid or expired." }, { status: 400 })
    }

    const member = await getFreeMemberByEmail(email)
    if (!member) {
      return NextResponse.json({ error: "Verification link is invalid or expired." }, { status: 400 })
    }

    await markMemberEmailVerified(email)
    await createMemberSession({
      memberId: member.id,
      email: member.email,
      name: member.name,
    })
    return NextResponse.json({ ok: true, email })
  } catch {
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 })
  }
}
