/**
 * Preview-only commercial validation helper.
 * Auth: x-saferu-preview-migrate === VERCEL_GIT_COMMIT_SHA (same as content-library-migrate),
 * or an authenticated admin session.
 *
 * GET  ?email=  → hostHash + balance snapshot (no secrets)
 * POST ?email=&confirm=1 → admin-debit monthly remaining to 0 on THIS deployment's DB
 */
import { createHash } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { getConfiguredDatabaseEnvVar, isDatabaseConfigured } from "@/lib/db"
import { getFreeMemberByEmail } from "@/lib/members-store"
import { getTokenStatus } from "@/lib/pio-generations"
import { adminDebitTokens } from "@/lib/pio-token-admin"
import { atomicRestoreReservationCredit } from "@/lib/pio-token-balances"
import { appendTokenLedger, listLegacyReservations, listTokenLedger } from "@/lib/pio-token-ledger"
import { unauthorizedIfNotAdmin } from "@/lib/require-admin-api"

export const dynamic = "force-dynamic"

const PROD_HOST_HASH = "d9e5e04eb3dd"
const WRONG_ISOLATION_HASH = "e730c84596e6"
const PRESS_QA_EMAIL_RE = /^press-qa[a-z0-9._+-]*@saferu\.com$/

function previewDeployAuthorized(req: NextRequest): boolean {
  if (process.env.VERCEL_ENV !== "preview") return false
  const sha = process.env.VERCEL_GIT_COMMIT_SHA?.trim()
  if (!sha) return false
  const header = req.headers.get("x-saferu-preview-migrate")?.trim()
  return Boolean(header && header === sha)
}

async function authorize(req: NextRequest): Promise<NextResponse | null> {
  if (previewDeployAuthorized(req)) return null
  return unauthorizedIfNotAdmin()
}

function dbHostFingerprint(): {
  configured: boolean
  envVar: string | null
  hostHash: string | null
  dbNameHash: string | null
} {
  const envVar = getConfiguredDatabaseEnvVar()
  const raw = envVar ? process.env[envVar] : ""
  if (!raw) {
    return { configured: false, envVar, hostHash: null, dbNameHash: null }
  }
  try {
    const u = new URL(raw)
    return {
      configured: true,
      envVar,
      hostHash: createHash("sha256").update(u.hostname).digest("hex").slice(0, 12),
      dbNameHash: createHash("sha256")
        .update((u.pathname || "").replace(/^\//, ""))
        .digest("hex")
        .slice(0, 12),
    }
  } catch {
    return { configured: true, envVar, hostHash: null, dbNameHash: null }
  }
}

async function snapshot(email: string) {
  const db = dbHostFingerprint()
  const member = await getFreeMemberByEmail(email)
  const balance = await getTokenStatus(email)
  const ledger = await listTokenLedger({ email, limit: 12 })
  return {
    email,
    db,
    memberIdPrefix: member?.id ? String(member.id).slice(0, 8) : null,
    emailVerified: member?.emailVerifiedAt != null,
    balance,
    ledgerCount: ledger.total,
    latestKinds: ledger.entries.slice(0, 8).map((e) => ({
      kind: e.kind,
      status: e.status,
      tokensDelta: e.tokensDelta,
      action: e.action,
      createdAt: e.createdAt,
    })),
  }
}

export async function GET(req: NextRequest) {
  const denied = await authorize(req)
  if (denied) return denied

  if (process.env.VERCEL_ENV === "production") {
    return NextResponse.json({ ok: false, error: "refusing_production" }, { status: 403 })
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: false, error: "database_not_configured" }, { status: 500 })
  }

  const email = (req.nextUrl.searchParams.get("email") || "a@saferu.com").trim().toLowerCase()
  const snap = await snapshot(email)
  if (snap.db.hostHash === PROD_HOST_HASH) {
    return NextResponse.json({
      ok: false,
      error: "refusing_production_db",
      ...snap,
    }, { status: 403 })
  }
  if (req.nextUrl.searchParams.get("detail") === "1") {
    // Read-only support detail: ledger rows + legacy reservations (no prompts/secrets).
    const ledger = await listTokenLedger({ email, limit: 100 })
    const reservations = await listLegacyReservations(email)
    return NextResponse.json({
      ok: true,
      mode: "status_detail",
      ...snap,
      ledgerDetail: ledger.entries
        .slice()
        .reverse()
        .map((e) => ({
          id: e.id.slice(0, 8),
          createdAt: e.createdAt,
          kind: e.kind,
          status: e.status,
          feature: e.feature,
          action: e.action,
          description: e.description,
          projectTitle: e.projectTitle,
          tokensDelta: e.tokensDelta,
          monthlyConsumed: e.monthlyConsumed,
          packsConsumed: e.packsConsumed,
          balanceBefore: e.balanceBefore,
          balanceAfter: e.balanceAfter,
          reservationId: e.reservationId ? e.reservationId.slice(0, 8) : null,
        })),
      reservations: reservations.map((r) => ({
        id: r.id.slice(0, 8),
        createdAt: r.createdAt,
        amount: r.amount,
        status: r.status,
        feature: r.feature,
        action: r.action,
        description: r.description,
      })),
    })
  }
  return NextResponse.json({ ok: true, mode: "status", ...snap })
}

export async function POST(req: NextRequest) {
  const denied = await authorize(req)
  if (denied) return denied

  if (process.env.VERCEL_ENV === "production") {
    return NextResponse.json({ ok: false, error: "refusing_production" }, { status: 403 })
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: false, error: "database_not_configured" }, { status: 500 })
  }

  const email = (req.nextUrl.searchParams.get("email") || "a@saferu.com").trim().toLowerCase()
  const confirm = req.nextUrl.searchParams.get("confirm") === "1"
  if (!confirm) {
    return NextResponse.json({ ok: false, error: "set confirm=1" }, { status: 400 })
  }

  const beforeSnap = await snapshot(email)
  if (beforeSnap.db.hostHash === PROD_HOST_HASH) {
    return NextResponse.json({
      ok: false,
      error: "refusing_production_db",
      before: beforeSnap,
    }, { status: 403 })
  }
  if (beforeSnap.db.hostHash === WRONG_ISOLATION_HASH) {
    return NextResponse.json({
      ok: false,
      error: "refusing_known_wrong_isolation_db",
      before: beforeSnap,
    }, { status: 409 })
  }

  // ADMIN QA modes (Preview only, press-qa* members only): used by the Press Center browser audit.
  //   mode=debit_all            → debit total remaining (monthly + packs), labeled ADMIN QA
  //   mode=credit&monthly=M&packs=P → bucket-exact restore, labeled ADMIN QA RESTORE
  const mode = req.nextUrl.searchParams.get("mode") || ""
  if (mode === "debit_all" || mode === "credit") {
    if (!PRESS_QA_EMAIL_RE.test(email)) {
      return NextResponse.json({ ok: false, error: "qa_mode_requires_press-qa_member" }, { status: 400 })
    }
    const member = await getFreeMemberByEmail(email)
    if (mode === "credit") {
      // Bucket-exact restore: the monthly part lowers monthly_used, the packs part adds packs.
      const monthly = Math.floor(Number(req.nextUrl.searchParams.get("monthly") || 0))
      const packs = Math.floor(Number(req.nextUrl.searchParams.get("packs") || 0))
      if (![monthly, packs].every((n) => Number.isFinite(n) && n >= 0 && n <= 500_000) || monthly + packs < 1) {
        return NextResponse.json({ ok: false, error: "amount_out_of_range" }, { status: 400 })
      }
      const credit = await atomicRestoreReservationCredit(email, monthly, packs)
      await appendTokenLedger({
        email,
        memberId: member?.id,
        kind: "admin_credit",
        status: "adjusted",
        feature: "admin",
        action: "admin_qa_restore",
        description: `ADMIN QA RESTORE: +${credit.credited.toLocaleString()} tokens (monthly ${monthly.toLocaleString()}, packs ${packs.toLocaleString()}) restoring the press-qa balance after the insufficient-token modal test (Preview only, not a purchase, hostHash ${beforeSnap.db.hostHash})`,
        tokensDelta: credit.credited,
        monthlyConsumed: 0,
        packsConsumed: 0,
        balanceBefore: credit.balanceBefore,
        balanceAfter: credit.balanceAfter,
        monthKey: credit.monthKey,
      })
      return NextResponse.json({ ok: true, mode, monthly, packs, before: beforeSnap, after: await snapshot(email) })
    }
    const total = beforeSnap.balance.remaining
    if (total <= 0) {
      return NextResponse.json({ ok: true, alreadyExhausted: true, mode, before: beforeSnap, after: beforeSnap })
    }
    const debit = await adminDebitTokens({
      email,
      amount: total,
      memberId: member?.id,
      description: `ADMIN QA: debit all remaining tokens (${total.toLocaleString()}, monthly + packs) to test the insufficient-token modal on Preview hostHash ${beforeSnap.db.hostHash} — administrative adjustment, not AI usage. Restored by ADMIN QA RESTORE.`,
    })
    const monthlyPart = Math.min(total, beforeSnap.balance.monthlyRemaining)
    return NextResponse.json({ ok: debit.success, error: debit.error || null, mode, debitAmount: total, debitSplit: { monthly: monthlyPart, packs: total - monthlyPart }, before: beforeSnap, after: await snapshot(email) })
  }

  const debitAmount = beforeSnap.balance.monthlyRemaining
  if (debitAmount <= 0) {
    return NextResponse.json({
      ok: true,
      alreadyExhausted: true,
      before: beforeSnap,
      after: beforeSnap,
    })
  }

  const member = await getFreeMemberByEmail(email)
  const result = await adminDebitTokens({
    email,
    amount: debitAmount,
    memberId: member?.id,
    description: `ADMIN SIMULATION: Exhaust monthly allowance (${debitAmount.toLocaleString()} tokens) for commercial token-pack testing on Preview hostHash ${beforeSnap.db.hostHash} — administrative adjustment, not AI usage.`,
  })

  const afterSnap = await snapshot(email)
  return NextResponse.json({
    ok: result.success,
    error: result.error || null,
    debitAmount,
    before: beforeSnap,
    after: afterSnap,
  })
}
