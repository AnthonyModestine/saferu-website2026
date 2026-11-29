/**
 * Preview-only: provision a dedicated Press Center QA member (automated AI testing).
 * Auth: x-saferu-preview-migrate === VERCEL_GIT_COMMIT_SHA (Preview deploys only).
 *
 * POST ?confirm=1  JSON body:
 *   { email, name?, passwordHash, creditTokens?, creditDescription?, trialDays? }
 *
 * - passwordHash is a precomputed scrypt "salt:hash" (plaintext never sent).
 * - Refuses Production, refuses any DB whose hostHash != EXPECTED_PREVIEW_HOST_HASH.
 * - Email must match press-qa*@saferu.com (never a@saferu.com).
 * - Credits via existing addTokenPack(admin_credit) ledger accounting (packs only).
 * - Paid access via existing pio_trials (isOnActiveTrial) — no Stripe/billing changes.
 */
import { createHash } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { ensureSchema, getConfiguredDatabaseEnvVar, getSql, isDatabaseConfigured } from "@/lib/db"
import { getFreeMemberByEmail } from "@/lib/members-store"
import { addTokenPack, getTokenStatus } from "@/lib/pio-generations"
import { getTrialEnd, isOnActiveTrial, setTrial } from "@/lib/pio-trial"
import { appendTokenLedger, listTokenLedger } from "@/lib/pio-token-ledger"
import { atomicRestoreReservationCredit } from "@/lib/pio-token-balances"

export const dynamic = "force-dynamic"

const EXPECTED_PREVIEW_HOST_HASH = "884539a08487"
const PROD_HOST_HASH = "d9e5e04eb3dd"
const QA_EMAIL_RE = /^press-qa[a-z0-9._+-]*@saferu\.com$/
const MAX_CREDIT = 500_000

function authorized(req: NextRequest): boolean {
  if (process.env.VERCEL_ENV !== "preview") return false
  const sha = process.env.VERCEL_GIT_COMMIT_SHA?.trim()
  if (!sha) return false
  const header = req.headers.get("x-saferu-preview-migrate")?.trim()
  return Boolean(header && header === sha)
}

function hostHash(): string | null {
  const envVar = getConfiguredDatabaseEnvVar()
  const raw = envVar ? process.env[envVar] : ""
  if (!raw) return null
  try {
    return createHash("sha256").update(new URL(raw).hostname).digest("hex").slice(0, 12)
  } catch {
    return null
  }
}

async function qaSnapshot(email: string) {
  const member = await getFreeMemberByEmail(email)
  const balance = await getTokenStatus(email)
  const ledger = await listTokenLedger({ email, limit: 5 })
  const trialEnd = await getTrialEnd(email)
  return {
    email,
    memberIdPrefix: member?.id ? String(member.id).slice(0, 8) : null,
    emailVerified: member?.emailVerifiedAt != null,
    hasPassword: Boolean(member?.passwordHash),
    balance,
    ledgerCount: ledger.total,
    trialEndAt: trialEnd,
    activeTrial: await isOnActiveTrial(email),
  }
}

export async function POST(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })
  }
  if (process.env.VERCEL_ENV === "production") {
    return NextResponse.json({ ok: false, error: "refusing_production" }, { status: 403 })
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: false, error: "database_not_configured" }, { status: 500 })
  }
  const hh = hostHash()
  if (hh === PROD_HOST_HASH || hh !== EXPECTED_PREVIEW_HOST_HASH) {
    return NextResponse.json({ ok: false, error: "refusing_unexpected_db", hostHash: hh }, { status: 403 })
  }
  if (req.nextUrl.searchParams.get("confirm") !== "1") {
    return NextResponse.json({ ok: false, error: "set confirm=1" }, { status: 400 })
  }

  let body: {
    email?: string
    name?: string
    passwordHash?: string
    creditTokens?: number
    creditDescription?: string
    trialDays?: number
  }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 })
  }

  const email = String(body.email || "").trim().toLowerCase()
  if (!QA_EMAIL_RE.test(email)) {
    return NextResponse.json({ ok: false, error: "email_must_match_press-qa*@saferu.com" }, { status: 400 })
  }
  // QA-only fixture: give press-qa monthly allowance back so B-1 (monthly-bucket refund)
  // can be exercised live. Labeled admin ledger row; same guards as provisioning (Preview,
  // hostHash 884539a08487, press-qa*@saferu.com only). Never touches packs.
  if ((body as { action?: string }).action === "restore_monthly") {
    const tokens = Math.floor(Number(body.creditTokens || 0))
    if (tokens < 1 || tokens > 100_000) {
      return NextResponse.json({ ok: false, error: "tokens_out_of_range" }, { status: 400 })
    }
    const member = await getFreeMemberByEmail(email)
    if (!member) {
      return NextResponse.json({ ok: false, error: "member_not_found" }, { status: 404 })
    }
    const before = await qaSnapshot(email)
    const credit = await atomicRestoreReservationCredit(email, tokens, 0)
    await appendTokenLedger({
      email,
      memberId: member.id,
      kind: "admin_credit",
      status: "adjusted",
      feature: "admin",
      action: "admin_qa_restore_monthly",
      description: `ADMIN QA TEST FIXTURE: restore ${credit.credited.toLocaleString()} monthly-allowance tokens (monthly bucket, not packs) so B-1 can be validated live (Preview only, not a purchase)`,
      tokensDelta: credit.credited,
      monthlyConsumed: 0,
      packsConsumed: 0,
      balanceBefore: credit.balanceBefore,
      balanceAfter: credit.balanceAfter,
      monthKey: credit.monthKey,
    })
    return NextResponse.json({
      ok: true,
      hostHash: hh,
      actions: ["restored_monthly"],
      before,
      after: await qaSnapshot(email),
    })
  }

  const passwordHash = String(body.passwordHash || "")
  if (!/^[0-9a-f]{32}:[0-9a-f]{128}$/.test(passwordHash)) {
    return NextResponse.json({ ok: false, error: "invalid_password_hash_format" }, { status: 400 })
  }
  const creditTokens = Math.floor(Number(body.creditTokens || 0))
  if (creditTokens < 0 || creditTokens > MAX_CREDIT) {
    return NextResponse.json({ ok: false, error: "credit_out_of_range" }, { status: 400 })
  }
  const trialDays = Math.floor(Number(body.trialDays || 0))
  if (trialDays < 0 || trialDays > 365) {
    return NextResponse.json({ ok: false, error: "trial_days_out_of_range" }, { status: 400 })
  }

  const before = await qaSnapshot(email)
  const actions: string[] = []

  await ensureSchema()
  let member = await getFreeMemberByEmail(email)
  if (!member) {
    const id = crypto.randomUUID()
    const now = Math.floor(Date.now() / 1000)
    await getSql()`
      INSERT INTO free_members (
        id, email, name, agency, department_type, department_other, password_hash, created_at, email_verified_at
      ) VALUES (
        ${id}, ${email}, ${String(body.name || "SaferU Press QA").slice(0, 80)}, ${"SaferU"},
        ${"other"}, ${"automated-qa"}, ${passwordHash}, ${now}, ${now}
      )
    `
    member = await getFreeMemberByEmail(email)
    actions.push("member_created")
  } else {
    actions.push("member_exists_unchanged")
  }
  if (!member) {
    return NextResponse.json({ ok: false, error: "member_create_failed" }, { status: 500 })
  }

  // Credit once only (idempotent): skip if any ledger rows already exist for this email.
  if (creditTokens > 0) {
    if (before.ledgerCount === 0) {
      await addTokenPack(email, creditTokens, {
        source: "admin_credit",
        description:
          body.creditDescription?.slice(0, 300) ||
          `ADMIN QA TEST ALLOWANCE: +${creditTokens.toLocaleString()} purchased tokens for Press Center automated AI testing (Preview only, not a purchase)`,
        memberId: member.id,
      })
      actions.push("credited_packs")
    } else {
      actions.push("credit_skipped_ledger_not_empty")
    }
  }

  if (trialDays > 0) {
    if (!before.activeTrial) {
      await setTrial(email, trialDays)
      actions.push("trial_granted")
    } else {
      actions.push("trial_already_active")
    }
  }

  const after = await qaSnapshot(email)
  return NextResponse.json({
    ok: true,
    hostHash: hh,
    actions,
    before,
    after,
  })
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })
  }
  if (process.env.VERCEL_ENV === "production") {
    return NextResponse.json({ ok: false, error: "refusing_production" }, { status: 403 })
  }
  const email = (req.nextUrl.searchParams.get("email") || "").trim().toLowerCase()
  if (!QA_EMAIL_RE.test(email)) {
    return NextResponse.json({ ok: false, error: "email_must_match_press-qa*@saferu.com" }, { status: 400 })
  }
  return NextResponse.json({ ok: true, hostHash: hostHash(), ...(await qaSnapshot(email)) })
}
