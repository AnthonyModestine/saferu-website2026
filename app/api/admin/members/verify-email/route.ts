import { NextResponse } from "next/server"
import { getAdminSession } from "@/lib/admin-session"
import { getFreeMemberByEmail, markMemberEmailVerified } from "@/lib/members-store"
import { recordAdminAudit } from "@/lib/admin-audit"

const ALLOWED_EVIDENCE = new Set([
  "customer_confirmed_inbox_access",
  "agency_official_email_match",
  "support_ticket_verified",
  "in_person_identity_check",
])

/**
 * Support-only: mark a member email verified without a token.
 * Requires admin session + documented evidence. Does not touch Stripe or credits.
 * Customers cannot invoke this (admin cookie required).
 */
export async function POST(request: Request) {
  const session = await getAdminSession()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const body = await request.json().catch(() => ({}))
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : ""
    const evidenceRaw = typeof body.evidence === "string" ? body.evidence.trim() : ""
    const evidenceNote =
      typeof body.evidenceNote === "string" ? body.evidenceNote.trim().slice(0, 300) : ""

    if (!email) {
      return NextResponse.json({ error: "Email is required" }, { status: 400 })
    }
    if (!ALLOWED_EVIDENCE.has(evidenceRaw)) {
      return NextResponse.json(
        {
          error:
            "evidence is required and must be one of: customer_confirmed_inbox_access, agency_official_email_match, support_ticket_verified, in_person_identity_check",
        },
        { status: 400 }
      )
    }

    const member = await getFreeMemberByEmail(email)
    if (!member) {
      return NextResponse.json({ error: "Member not found" }, { status: 404 })
    }

    await markMemberEmailVerified(email)
    await recordAdminAudit({
      action: "email_verify_manual",
      adminEmail: session.email,
      adminId: session.adminId,
      targetEmail: email,
      evidence: evidenceNote ? `${evidenceRaw}: ${evidenceNote}` : evidenceRaw,
    })

    return NextResponse.json({ ok: true, email, audited: true })
  } catch {
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 })
  }
}
