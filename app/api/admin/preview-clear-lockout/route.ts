/**
 * Preview-only: inspect / clear login_attempt_state for admin (and optional member) lockouts.
 * Auth: x-saferu-preview-migrate === VERCEL_GIT_COMMIT_SHA (Preview deploys only).
 *
 * GET  → list matching lockout rows (no secrets)
 * POST ?confirm=1 → DELETE matching rows (active locks included)
 *
 * Refuses Production env and any DB whose hostHash != 884539a08487.
 */
import { createHash } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { ensureSchema, getConfiguredDatabaseEnvVar, getSql, isDatabaseConfigured } from "@/lib/db"
import { listAdminUsers } from "@/lib/admin-users-store"
import { loginKey, normalizeEmail } from "@/lib/login-lockout"

export const dynamic = "force-dynamic"

const EXPECTED_PREVIEW_HOST_HASH = "884539a08487"
const PROD_HOST_HASH = "d9e5e04eb3dd"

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

async function targetKeys(): Promise<Map<string, { label: string }>> {
  const map = new Map<string, { label: string }>()
  const admins = await listAdminUsers()
  for (const admin of admins) {
    map.set(loginKey("admin", `id:${admin.id}`), {
      label: `admin:${admin.username || admin.email}`,
    })
  }
  for (const id of [
    "superadmin",
    "admin",
    "a@saferu.com",
    "amodesti",
    "a",
    "caitlinmodestine@gmail.com",
    "__bootstrap__",
  ]) {
    map.set(loginKey("admin", normalizeEmail(id)), { label: `admin-identifier:${id}` })
  }
  map.set(loginKey("member", "a@saferu.com"), { label: "member:a@saferu.com" })
  return map
}

function refuseIfUnsafe(): NextResponse | null {
  if (process.env.VERCEL_ENV === "production") {
    return NextResponse.json({ ok: false, error: "refusing_production" }, { status: 403 })
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: false, error: "database_not_configured" }, { status: 500 })
  }
  const hh = hostHash()
  if (hh === PROD_HOST_HASH || hh !== EXPECTED_PREVIEW_HOST_HASH) {
    return NextResponse.json(
      { ok: false, error: "refusing_unexpected_db", hostHash: hh },
      { status: 403 }
    )
  }
  return null
}

async function inspectRows(keys: Map<string, { label: string }>) {
  await ensureSchema()
  const db = getSql()
  const now = Date.now()
  const rows = []
  for (const [emailKey, meta] of keys) {
    const found = (await db`
      SELECT failed_count, locked_until_ms, updated_at_ms, blocked_count
      FROM login_attempt_state WHERE email_key = ${emailKey}
    `) as Array<{
      failed_count: number
      locked_until_ms: string | number | null
      updated_at_ms: string | number | null
      blocked_count: number
    }>
    const row = found[0]
    if (!row) continue
    const until = row.locked_until_ms == null ? null : Number(row.locked_until_ms)
    const locked = until != null && until > now
    rows.push({
      label: meta.label,
      emailKeyPrefix: emailKey.slice(0, 18),
      failedCount: Number(row.failed_count),
      locked,
      lockedUntilMs: until,
      retryAfterSeconds: locked ? Math.max(1, Math.ceil((until! - now) / 1000)) : 0,
      blockedCount: Number(row.blocked_count || 0),
      updatedAtMs: row.updated_at_ms == null ? null : Number(row.updated_at_ms),
    })
  }
  return { nowMs: now, rows }
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })
  }
  const refused = refuseIfUnsafe()
  if (refused) return refused

  const keys = await targetKeys()
  const snap = await inspectRows(keys)
  return NextResponse.json({
    ok: true,
    mode: "inspect",
    hostHash: hostHash(),
    envVar: getConfiguredDatabaseEnvVar(),
    policy: { maxFailures: 3, lockoutMinutes: 15 },
    ...snap,
  })
}

export async function POST(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })
  }
  const refused = refuseIfUnsafe()
  if (refused) return refused
  if (req.nextUrl.searchParams.get("confirm") !== "1") {
    return NextResponse.json({ ok: false, error: "set confirm=1" }, { status: 400 })
  }

  const keys = await targetKeys()
  await ensureSchema()
  const db = getSql()
  const now = Date.now()
  const cleared = []
  for (const [emailKey, meta] of keys) {
    const del = (await db`
      DELETE FROM login_attempt_state
      WHERE email_key = ${emailKey}
      RETURNING failed_count, locked_until_ms
    `) as Array<{ failed_count: number; locked_until_ms: string | number | null }>
    for (const row of del) {
      const until = row.locked_until_ms == null ? null : Number(row.locked_until_ms)
      cleared.push({
        label: meta.label,
        emailKeyPrefix: emailKey.slice(0, 18),
        failedCount: Number(row.failed_count),
        wasLocked: until != null && until > now,
      })
    }
  }

  const after = await inspectRows(keys)
  return NextResponse.json({
    ok: true,
    mode: "clear",
    hostHash: hostHash(),
    envVar: getConfiguredDatabaseEnvVar(),
    policy: { maxFailures: 3, lockoutMinutes: 15 },
    cleared,
    remaining: after.rows,
  })
}
