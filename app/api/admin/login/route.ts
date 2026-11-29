import { NextResponse } from "next/server"
import { verifyAdminPassword } from "@/lib/admin-auth"
import { resolveAdminLockoutKey } from "@/lib/admin-login-key"
import { checkAuthRateLimit, getClientIp } from "@/lib/auth-rate-limit"
import {
  clearAttempts,
  failureMessage,
  getLockoutStatus,
  lockoutBody,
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
    let body: { identifier?: unknown; password?: unknown } = {}
    try {
      body = await request.json()
    } catch {
      body = {}
    }
    const identifier = typeof body.identifier === "string" ? body.identifier.trim() : ""
    const password = typeof body.password === "string" ? body.password : ""
    const accountKey = identifier ? await resolveAdminLockoutKey(identifier) : null

    // 1. Account lockout (fixed 15 min, never extended by attempts during lockout).
    if (accountKey) {
      const status = await getLockoutStatus(accountKey)
      if (status.locked) return lockedResponse(status.retryAfterMs)
    }

    // 2. IP rate limit (unchanged).
    if (!(await checkAuthRateLimit(`admin-login:${ip}`, 10, 15 * 60 * 1000))) {
      return NextResponse.json(
        { error: "Too many login attempts. Please try again in 15 minutes." },
        { status: 429 }
      )
    }

    if (!identifier || !password || !accountKey) {
      return NextResponse.json({ error: "Username and password are required" }, { status: 400 })
    }

    const isValid = await verifyAdminPassword(identifier, password)
    if (!isValid) {
      const result = await recordFailedAttempt(accountKey, { ip })
      if (result.locked) return lockedResponse(result.retryAfterMs)
      return NextResponse.json(
        {
          error: failureMessage("Invalid username or password", result.attemptsRemaining),
          attemptsRemaining: result.attemptsRemaining,
        },
        { status: 401 }
      )
    }

    await clearAttempts(accountKey, { ip })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 })
  }
}
