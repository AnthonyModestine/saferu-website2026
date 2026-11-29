/**
 * Shared Press Center access gate: session + email verification + paid/trial.
 */

import { NextResponse } from "next/server"
import { getMemberSession } from "@/lib/member-session"
import { getIsPaidByEmail } from "@/lib/member-access"
import { isOnActiveTrial } from "@/lib/pio-trial"
import { isLocalPreviewServer } from "@/lib/local-preview-server"
import { requireEmailVerified } from "@/lib/email-verification"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"

export type PressCenterSession = { email: string; memberId: string; name?: string }

/**
 * Require signed-in, email-verified member with Press Center access.
 * Optionally applies per-email / per-IP rate limits.
 */
export async function requirePressCenterAccess(
  request?: Request,
  rateKey?: string,
  rateLimit = 30,
  ipLimit = 60
): Promise<{ session: PressCenterSession } | NextResponse> {
  const session = await getMemberSession()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const unverified = await requireEmailVerified(session.email)
  if (unverified) return unverified

  const [stripePaid, trialActive, localPreview] = await Promise.all([
    getIsPaidByEmail(session.email),
    isOnActiveTrial(session.email),
    isLocalPreviewServer(),
  ])
  if (!stripePaid && !trialActive && !localPreview) {
    return NextResponse.json({ error: "Press Center subscription required" }, { status: 403 })
  }

  if (request && rateKey) {
    if (!checkRateLimit(`${rateKey}:${session.email}`, rateLimit, 60 * 60 * 1000)) {
      return NextResponse.json(
        { error: "Too many requests this hour.", code: "rate_limited" },
        { status: 429 }
      )
    }
    const ip = getClientIp(request)
    if (!checkRateLimit(`${rateKey}-ip:${ip}`, ipLimit, 60 * 60 * 1000)) {
      return NextResponse.json({ error: "Too many requests.", code: "rate_limited" }, { status: 429 })
    }
  }

  return {
    session: {
      email: session.email,
      memberId: session.memberId,
      name: session.name,
    },
  }
}
