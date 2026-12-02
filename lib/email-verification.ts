/**
 * Member email verification state and gates.
 *
 * Email ownership is established by a successful password login,
 * a single-use verification link, or an explicit administrator mark.
 * Press Center tools do not ask again after login.
 *
 * Stripe payments / subscriptions NEVER establish email ownership.
 * Subscriptions and generation credits are independent and are not cleared
 * when an account is unverified (safe migration: paid state + packs preserved).
 */

import { NextResponse } from "next/server"
import { getFreeMemberByEmail } from "@/lib/members-store"
import { LOCAL_PREVIEW_MEMBER } from "@/lib/local-preview"
import { isLocalPreviewServer } from "@/lib/local-preview-server"

export const EMAIL_UNVERIFIED_CODE = "email_unverified"

export function emailUnverifiedResponse(): NextResponse {
  return NextResponse.json(
    {
      error: "Please verify your email before continuing.",
      code: EMAIL_UNVERIFIED_CODE,
    },
    { status: 403 }
  )
}

/**
 * True when the member has verified email ownership.
 * Does not consult Stripe. Does not mutate verification state.
 */
export async function isMemberEmailVerified(email: string): Promise<boolean> {
  const normalized = email?.trim()?.toLowerCase()
  if (!normalized) return false

  if (await isLocalPreviewServer()) {
    if (!normalized || normalized === LOCAL_PREVIEW_MEMBER.email) return true
  }

  const member = await getFreeMemberByEmail(normalized)
  return Boolean(member?.emailVerifiedAt && member.emailVerifiedAt > 0)
}

/** Require verification; returns a 403 NextResponse when blocked. */
export async function requireEmailVerified(
  email: string
): Promise<NextResponse | null> {
  if (await isMemberEmailVerified(email)) return null
  return emailUnverifiedResponse()
}
