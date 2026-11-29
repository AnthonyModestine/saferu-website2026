import { NextResponse } from "next/server"
import { checkAdminSession } from "@/lib/admin-auth"
import { getFreeMemberByEmail } from "@/lib/members-store"
import {
  listLegacyReservations,
  listTokenLedger,
  summarizeTokenLedger,
} from "@/lib/pio-token-ledger"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"

export async function GET(request: Request) {
  const ok = await checkAdminSession()
  if (!ok) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const ip = getClientIp(request)
  if (!checkRateLimit(`admin-token-usage:${ip}`, 60, 60 * 1000)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 })
  }

  const url = new URL(request.url)
  const email = url.searchParams.get("email")?.trim().toLowerCase() || ""
  if (!email || !email.includes("@")) {
    return NextResponse.json({ error: "Valid email required" }, { status: 400 })
  }

  const feature = url.searchParams.get("feature")?.trim() || undefined
  const fromTs = Number(url.searchParams.get("from") || 0) || undefined
  const toTs = Number(url.searchParams.get("to") || 0) || undefined
  const limit = Number(url.searchParams.get("limit") || 100) || 100
  const offset = Number(url.searchParams.get("offset") || 0) || 0
  const format = url.searchParams.get("format")

  const member = await getFreeMemberByEmail(email)
  const [summary, ledger, legacy] = await Promise.all([
    summarizeTokenLedger(email),
    listTokenLedger({ email, feature, fromTs, toTs, limit, offset }),
    listLegacyReservations(email),
  ])

  if (format === "csv") {
    const header = [
      "created_at_iso",
      "email",
      "member_id",
      "kind",
      "status",
      "feature",
      "action",
      "description",
      "project_title",
      "tokens_delta",
      "monthly_consumed",
      "packs_consumed",
      "balance_before",
      "balance_after",
      "reservation_id",
      "month_key",
    ]
    const lines = [header.join(",")]
    for (const e of ledger.entries) {
      lines.push(
        [
          new Date(e.createdAt * 1000).toISOString(),
          e.email,
          e.memberId ?? "",
          e.kind,
          e.status,
          e.feature,
          e.action,
          JSON.stringify(e.description ?? ""),
          JSON.stringify(e.projectTitle ?? ""),
          e.tokensDelta,
          e.monthlyConsumed,
          e.packsConsumed,
          e.balanceBefore,
          e.balanceAfter,
          e.reservationId ?? "",
          e.monthKey,
        ].join(",")
      )
    }
    return new NextResponse(lines.join("\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="token-usage-${email.replace(/[^a-z0-9._-]/gi, "_")}.csv"`,
      },
    })
  }

  return NextResponse.json({
    email,
    memberId: member?.id ?? null,
    summary,
    transactions: ledger.entries,
    total: ledger.total,
    /**
     * Pre-ledger reservation rows (may lack feature labels).
     * Included so support can see factual historic reserves without inventing details.
     */
    legacyReservations: legacy,
    note:
      ledger.total === 0 && summary.current.used > 0
        ? "Detailed per-action history starts after this deploy. Current monthly used is still authoritative from pio_token_balances."
        : null,
  })
}
