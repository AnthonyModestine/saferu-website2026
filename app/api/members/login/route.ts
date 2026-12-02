import { NextResponse } from "next/server"
import { getFreeMemberByEmail, markMemberEmailVerified } from "@/lib/members-store"
import { verifyPassword } from "@/lib/password"
import { verifyDummyPassword } from "@/lib/dummy-password"
import { createMemberSession } from "@/lib/member-session"
import { isDisabled } from "@/lib/disabled-members"
import { checkAuthRateLimit, getClientIp } from "@/lib/auth-rate-limit"
import {
  clearAttempts,
  failureMessage,
  getLockoutStatus,
  lockoutBody,
  memberLoginKey,
  recordFailedAttempt,
} from "@/lib/login-lockout"

function lockedResponse(retryAfterMs: number) {
  const body = lockoutBody(retryAfterMs)
  return NextResponse.json(body, {
    status: 429,
    headers: { "Retry-After": String(body.retryAfterSeconds) },
  })
}

export async function POST(request: Request) {
  const ip = getClientIp(request)

  try {
    let body: { email?: unknown; password?: unknown } = {}
    try {
      body = await request.json()
    } catch {
      body = {}
    }
    const email = typeof body.email === "string" ? body.email.trim() : ""
    const password = typeof body.password === "string" ? body.password : ""
    const emailKey = email ? memberLoginKey(email) : null

    // 1. Account lockout (same result for known and unknown emails; never extends the lock).
    if (emailKey) {
      const status = await getLockoutStatus(emailKey)
      if (status.locked) return lockedResponse(status.retryAfterMs)
    }

    // 2. IP rate limit (unchanged).
    if (!(await checkAuthRateLimit(`member-login:${ip}`, 15, 15 * 60 * 1000))) {
      return NextResponse.json(
        { error: "Too many login attempts. Please try again in 15 minutes." },
        { status: 429 }
      )
    }

    if (!email || !password || !emailKey) {
      return NextResponse.json({ error: "Email and password are required" }, { status: 400 })
    }
    const disabled = await isDisabled(email)
    if (disabled) {
      return NextResponse.json({ error: "This account has been disabled. Contact support." }, { status: 403 })
    }

    // 3. Verify password (dummy verify for missing members -> uniform work and response).
    const member = await getFreeMemberByEmail(email)
    const valid =
      member && member.passwordHash
        ? await verifyPassword(password, member.passwordHash)
        : await verifyDummyPassword(password)

    if (!valid || !member) {
      const result = await recordFailedAttempt(emailKey, { ip })
      if (result.locked) return lockedResponse(result.retryAfterMs)
      return NextResponse.json(
        {
          error: failureMessage("Invalid email or password", result.attemptsRemaining),
          attemptsRemaining: result.attemptsRemaining,
        },
        { status: 401 }
      )
    }

    await clearAttempts(emailKey, { ip })
    try {
      await markMemberEmailVerified(member.email)
    } catch {
      // A failed stamp must not block a correct password.
    }
    await createMemberSession({
      memberId: member.id,
      email: member.email,
      name: member.name,
    })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 })
  }
}
