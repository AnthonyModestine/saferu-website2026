/**
 * Preview-only: mint a short-lived admin session for automated E2E.
 * Auth: x-saferu-preview-migrate === VERCEL_GIT_COMMIT_SHA (Preview deploys only).
 *
 * POST ?confirm=1
 * - Refuses Production / non-preview
 * - Refuses any DB whose hostHash != EXPECTED_PREVIEW_HOST_HASH
 * - Does not rotate passwords or touch Stripe/billing/tokens
 * - Sets saferu_admin_session cookie via createAdminSession
 */
import { createHash } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { createAdminSession } from "@/lib/admin-session"
import { listAdminUsers } from "@/lib/admin-users-store"
import { getConfiguredDatabaseEnvVar, isDatabaseConfigured } from "@/lib/db"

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

export async function POST(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })
  }
  if (process.env.VERCEL_ENV === "production") {
    return NextResponse.json({ ok: false, error: "refusing_production" }, { status: 403 })
  }
  if (req.nextUrl.searchParams.get("confirm") !== "1") {
    return NextResponse.json({ ok: false, error: "set confirm=1" }, { status: 400 })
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

  const admins = await listAdminUsers()
  const preferred =
    admins.find((a) => a.email.trim().toLowerCase() === "a@saferu.com") || admins[0]
  if (!preferred) {
    return NextResponse.json({ ok: false, error: "no_admin_users" }, { status: 500 })
  }

  await createAdminSession({
    adminId: preferred.id,
    email: preferred.email,
  })

  return NextResponse.json({
    ok: true,
    hostHash: hh,
    adminEmail: preferred.email.trim().toLowerCase(),
    adminIdPrefix: preferred.id.slice(0, 8),
  })
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })
  }
  if (process.env.VERCEL_ENV === "production") {
    return NextResponse.json({ ok: false, error: "refusing_production" }, { status: 403 })
  }
  return NextResponse.json({
    ok: true,
    hostHash: hostHash(),
    hint: "POST ?confirm=1 to mint Preview admin session cookie",
  })
}
