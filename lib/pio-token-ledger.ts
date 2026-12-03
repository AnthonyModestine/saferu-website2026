/**
 * Append-only token usage ledger written by the same balance mutations
 * in lib/pio-token-balances.ts (source of truth for balances).
 */
import "server-only"
import { readFile, writeFile, mkdir } from "fs/promises"
import path from "path"
import { ensureSchema, getSql, isDatabaseConfigured } from "@/lib/db"
import { MONTHLY_TOKEN_QUOTA } from "@/lib/pio-generations-constants"
import type {
  TokenLedgerEntry,
  TokenLedgerFeature,
  TokenLedgerKind,
  TokenLedgerStatus,
  TokenLedgerSummary,
  TokenUsageContext,
} from "@/lib/pio-token-ledger-types"

const DATA_DIR = path.join(process.cwd(), "data")
const LEDGER_FILE = path.join(DATA_DIR, "pio-token-ledger.json")

export type LedgerWriteInput = {
  id?: string
  email: string
  memberId?: string | null
  kind: TokenLedgerKind
  status: TokenLedgerStatus
  feature: TokenLedgerFeature
  action: string
  description?: string | null
  projectTitle?: string | null
  tokensDelta: number
  monthlyConsumed?: number
  packsConsumed?: number
  balanceBefore: number
  balanceAfter: number
  reservationId?: string | null
  monthKey: string
  createdAt?: number
}

type FileStore = { entries: TokenLedgerEntry[] }

function sanitizeText(value: string | null | undefined, max = 200): string | null {
  if (!value) return null
  const cleaned = value.replace(/\s+/g, " ").trim().slice(0, max)
  return cleaned || null
}

async function readFileStore(): Promise<FileStore> {
  try {
    const raw = await readFile(LEDGER_FILE, "utf-8")
    const data = JSON.parse(raw) as FileStore
    return Array.isArray(data?.entries) ? data : { entries: [] }
  } catch {
    return { entries: [] }
  }
}

async function writeFileStore(store: FileStore): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true })
  await writeFile(LEDGER_FILE, JSON.stringify(store, null, 2), "utf-8")
}

export async function ensureTokenLedgerSchema(): Promise<void> {
  if (!isDatabaseConfigured()) return
  await ensureSchema()
  const db = getSql()
  await db`
    CREATE TABLE IF NOT EXISTS pio_token_ledger (
      id TEXT PRIMARY KEY,
      created_at BIGINT NOT NULL,
      email TEXT NOT NULL,
      member_id TEXT,
      kind TEXT NOT NULL,
      status TEXT NOT NULL,
      feature TEXT NOT NULL,
      action TEXT NOT NULL,
      description TEXT,
      project_title TEXT,
      tokens_delta INT NOT NULL,
      monthly_consumed INT NOT NULL DEFAULT 0,
      packs_consumed INT NOT NULL DEFAULT 0,
      balance_before INT NOT NULL,
      balance_after INT NOT NULL,
      reservation_id TEXT,
      month_key TEXT NOT NULL
    )
  `
  await db`CREATE INDEX IF NOT EXISTS idx_pio_token_ledger_email_created ON pio_token_ledger (email, created_at DESC)`
  await db`CREATE INDEX IF NOT EXISTS idx_pio_token_ledger_reservation ON pio_token_ledger (reservation_id)`
  await db`CREATE INDEX IF NOT EXISTS idx_pio_token_ledger_feature ON pio_token_ledger (email, feature)`
  // Enrich reservations for support history without inventing past rows
  await db`ALTER TABLE pio_token_reservations ADD COLUMN IF NOT EXISTS feature TEXT`
  await db`ALTER TABLE pio_token_reservations ADD COLUMN IF NOT EXISTS action TEXT`
  await db`ALTER TABLE pio_token_reservations ADD COLUMN IF NOT EXISTS description TEXT`
  await db`ALTER TABLE pio_token_reservations ADD COLUMN IF NOT EXISTS member_id TEXT`
  await db`ALTER TABLE pio_token_reservations ADD COLUMN IF NOT EXISTS project_title TEXT`
  await db`ALTER TABLE pio_token_reservations ADD COLUMN IF NOT EXISTS monthly_consumed INT`
  await db`ALTER TABLE pio_token_reservations ADD COLUMN IF NOT EXISTS packs_consumed INT`
  await db`ALTER TABLE pio_token_reservations ADD COLUMN IF NOT EXISTS balance_before INT`
  await db`ALTER TABLE pio_token_reservations ADD COLUMN IF NOT EXISTS balance_after INT`
  await db`ALTER TABLE pio_token_reservations ADD COLUMN IF NOT EXISTS finalized_at BIGINT`
}

export async function appendTokenLedger(input: LedgerWriteInput): Promise<TokenLedgerEntry> {
  await ensureTokenLedgerSchema()
  const entry: TokenLedgerEntry = {
    id: input.id || crypto.randomUUID(),
    createdAt: input.createdAt ?? Math.floor(Date.now() / 1000),
    email: input.email.trim().toLowerCase(),
    memberId: input.memberId?.trim() || null,
    kind: input.kind,
    status: input.status,
    feature: input.feature,
    action: input.action,
    description: sanitizeText(input.description),
    projectTitle: sanitizeText(input.projectTitle, 120),
    tokensDelta: Math.trunc(input.tokensDelta),
    monthlyConsumed: Math.max(0, Math.floor(input.monthlyConsumed || 0)),
    packsConsumed: Math.max(0, Math.floor(input.packsConsumed || 0)),
    balanceBefore: Math.max(0, Math.floor(input.balanceBefore)),
    balanceAfter: Math.max(0, Math.floor(input.balanceAfter)),
    reservationId: input.reservationId || null,
    monthKey: input.monthKey,
  }

  if (isDatabaseConfigured()) {
    await getSql()`
      INSERT INTO pio_token_ledger (
        id, created_at, email, member_id, kind, status, feature, action,
        description, project_title, tokens_delta, monthly_consumed, packs_consumed,
        balance_before, balance_after, reservation_id, month_key
      ) VALUES (
        ${entry.id}, ${entry.createdAt}, ${entry.email}, ${entry.memberId},
        ${entry.kind}, ${entry.status}, ${entry.feature}, ${entry.action},
        ${entry.description}, ${entry.projectTitle}, ${entry.tokensDelta},
        ${entry.monthlyConsumed}, ${entry.packsConsumed},
        ${entry.balanceBefore}, ${entry.balanceAfter}, ${entry.reservationId}, ${entry.monthKey}
      )
      ON CONFLICT (id) DO NOTHING
    `
    return entry
  }

  const store = await readFileStore()
  if (!store.entries.some((e) => e.id === entry.id)) {
    store.entries.push(entry)
    await writeFileStore(store)
  }
  return entry
}

export async function updateTokenLedgerByReservation(
  reservationId: string,
  email: string,
  patch: Partial<
    Pick<
      TokenLedgerEntry,
      | "status"
      | "kind"
      | "tokensDelta"
      | "monthlyConsumed"
      | "packsConsumed"
      | "balanceAfter"
      | "description"
    >
  >
): Promise<void> {
  await ensureTokenLedgerSchema()
  const key = email.trim().toLowerCase()
  if (isDatabaseConfigured()) {
    const rows = await getSql()`
      SELECT id FROM pio_token_ledger
      WHERE reservation_id = ${reservationId} AND email = ${key}
      ORDER BY created_at DESC
      LIMIT 1
    `
    const id = (rows as { id: string }[])[0]?.id
    if (!id) return
    await getSql()`
      UPDATE pio_token_ledger
      SET
        status = COALESCE(${patch.status ?? null}, status),
        kind = COALESCE(${patch.kind ?? null}, kind),
        tokens_delta = COALESCE(${patch.tokensDelta ?? null}, tokens_delta),
        monthly_consumed = COALESCE(${patch.monthlyConsumed ?? null}, monthly_consumed),
        packs_consumed = COALESCE(${patch.packsConsumed ?? null}, packs_consumed),
        balance_after = COALESCE(${patch.balanceAfter ?? null}, balance_after),
        description = COALESCE(${patch.description ?? null}, description)
      WHERE id = ${id}
    `
    return
  }

  const store = await readFileStore()
  const idx = [...store.entries]
    .reverse()
    .findIndex((e) => e.reservationId === reservationId && e.email === key)
  if (idx < 0) return
  const realIdx = store.entries.length - 1 - idx
  store.entries[realIdx] = { ...store.entries[realIdx], ...patch }
  await writeFileStore(store)
}

function mapRow(row: Record<string, unknown>): TokenLedgerEntry {
  return {
    id: String(row.id),
    createdAt: Number(row.created_at),
    email: String(row.email),
    memberId: row.member_id ? String(row.member_id) : null,
    kind: String(row.kind) as TokenLedgerKind,
    status: String(row.status) as TokenLedgerStatus,
    feature: String(row.feature) as TokenLedgerFeature,
    action: String(row.action),
    description: row.description ? String(row.description) : null,
    projectTitle: row.project_title ? String(row.project_title) : null,
    tokensDelta: Number(row.tokens_delta),
    monthlyConsumed: Number(row.monthly_consumed || 0),
    packsConsumed: Number(row.packs_consumed || 0),
    balanceBefore: Number(row.balance_before),
    balanceAfter: Number(row.balance_after),
    reservationId: row.reservation_id ? String(row.reservation_id) : null,
    monthKey: String(row.month_key),
  }
}

export type TokenLedgerQuery = {
  email: string
  feature?: string
  fromTs?: number
  toTs?: number
  limit?: number
  offset?: number
}

export async function listTokenLedger(
  query: TokenLedgerQuery
): Promise<{ entries: TokenLedgerEntry[]; total: number }> {
  await ensureTokenLedgerSchema()
  const email = query.email.trim().toLowerCase()
  const limit = Math.min(Math.max(query.limit ?? 100, 1), 500)
  const offset = Math.max(query.offset ?? 0, 0)
  const feature = query.feature?.trim() || null
  const fromTs = query.fromTs ?? 0
  const toTs = query.toTs ?? Math.floor(Date.now() / 1000) + 10

  if (isDatabaseConfigured()) {
    const countRows = await getSql()`
      SELECT COUNT(*)::int AS n
      FROM pio_token_ledger
      WHERE email = ${email}
        AND created_at >= ${fromTs}
        AND created_at <= ${toTs}
        AND (${feature}::text IS NULL OR feature = ${feature})
    `
    const total = Number((countRows as { n: number }[])[0]?.n || 0)
    const rows = await getSql()`
      SELECT *
      FROM pio_token_ledger
      WHERE email = ${email}
        AND created_at >= ${fromTs}
        AND created_at <= ${toTs}
        AND (${feature}::text IS NULL OR feature = ${feature})
      ORDER BY created_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `
    return {
      entries: (rows as Record<string, unknown>[]).map(mapRow),
      total,
    }
  }

  const store = await readFileStore()
  let entries = store.entries.filter((e) => e.email === email)
  entries = entries.filter((e) => e.createdAt >= fromTs && e.createdAt <= toTs)
  if (feature) entries = entries.filter((e) => e.feature === feature)
  entries.sort((a, b) => b.createdAt - a.createdAt)
  return { entries: entries.slice(offset, offset + limit), total: entries.length }
}

/** Legacy reservations (pre-ledger) — factual only, may lack feature labels. */
export async function listLegacyReservations(email: string): Promise<
  Array<{
    id: string
    createdAt: number
    amount: number
    status: string
    feature: string | null
    action: string | null
    description: string | null
  }>
> {
  const key = email.trim().toLowerCase()
  if (!isDatabaseConfigured()) return []
  await ensureTokenLedgerSchema()
  const rows = await getSql()`
    SELECT id, email, amount, status, created_at, feature, action, description
    FROM pio_token_reservations
    WHERE email = ${key}
    ORDER BY created_at DESC
    LIMIT 200
  `
  return (rows as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    createdAt: Number(r.created_at),
    amount: Number(r.amount),
    status: String(r.status),
    feature: r.feature ? String(r.feature) : null,
    action: r.action ? String(r.action) : null,
    description: r.description ? String(r.description) : null,
  }))
}

export async function summarizeTokenLedger(email: string): Promise<TokenLedgerSummary> {
  const key = email.trim().toLowerCase()
  const { getAtomicTokenStatus } = await import("@/lib/pio-token-balances")
  const current = await getAtomicTokenStatus(key)
  const month = `${new Date().getUTCFullYear()}-${String(new Date().getUTCMonth() + 1).padStart(2, "0")}`
  const { entries } = await listTokenLedger({ email: key, limit: 500 })

  let lifetimeConsumed = 0
  let periodConsumed = 0
  let packPurchases = 0
  let adminAdjustments = 0
  const byFeature: Record<string, number> = {}

  for (const e of entries) {
    if (e.tokensDelta < 0 && (e.status === "completed" || e.status === "held" || e.status === "adjusted")) {
      const used = Math.abs(e.tokensDelta)
      lifetimeConsumed += used
      if (e.monthKey === month) periodConsumed += used
      byFeature[e.feature] = (byFeature[e.feature] || 0) + used
    }
    if (e.kind === "pack_purchase" && e.tokensDelta > 0) packPurchases += e.tokensDelta
    if ((e.kind === "admin_credit" || e.kind === "admin_debit") && e.status === "adjusted") {
      adminAdjustments += e.tokensDelta
    }
  }

  // If ledger is empty but balance shows usage, report known used without inventing rows
  if (lifetimeConsumed === 0 && current.used > 0) {
    periodConsumed = current.used
    lifetimeConsumed = current.used
    byFeature.unknown = current.used
  }

  return {
    totalConsumed: lifetimeConsumed,
    lifetimeConsumed,
    periodConsumed,
    byFeature,
    packPurchases,
    adminAdjustments,
    current: {
      used: current.used,
      quota: current.quota || MONTHLY_TOKEN_QUOTA,
      monthlyRemaining: current.monthlyRemaining,
      packs: current.packs,
      remaining: current.remaining,
    },
  }
}

const PRODUCT_FEATURES = new Set([
  "graphic_studio",
  "press_center",
  "post_generator",
  "events",
  "holiday",
  "translate",
  "local_ideas",
  "customize_message",
])

export async function summarizeTokenUseInRange(
  startMs: number,
  endMs: number
): Promise<{
  byFeature: { feature: string; tokens: number; agencies: number }[]
  agenciesUsingMultipleTools: number
}> {
  const startSec = Math.floor(startMs / 1000)
  const endSec = Math.ceil(endMs / 1000)
  const consume = (entries: TokenLedgerEntry[]) => {
    const byFeature = new Map<string, { tokens: number; emails: Set<string> }>()
    const toolsByEmail = new Map<string, Set<string>>()
    for (const entry of entries) {
      if (entry.createdAt < startSec || entry.createdAt > endSec) continue
      if (entry.tokensDelta >= 0) continue
      if (entry.status !== "completed" && entry.status !== "held" && entry.status !== "adjusted") continue
      const used = Math.abs(entry.tokensDelta)
      const row = byFeature.get(entry.feature) ?? { tokens: 0, emails: new Set<string>() }
      row.tokens += used
      row.emails.add(entry.email)
      byFeature.set(entry.feature, row)
      if (PRODUCT_FEATURES.has(entry.feature) && (entry.status === "completed" || entry.status === "held")) {
        const tools = toolsByEmail.get(entry.email) ?? new Set<string>()
        tools.add(entry.feature)
        toolsByEmail.set(entry.email, tools)
      }
    }
    let agenciesUsingMultipleTools = 0
    for (const tools of toolsByEmail.values()) {
      if (tools.size >= 2) agenciesUsingMultipleTools += 1
    }
    return {
      byFeature: [...byFeature.entries()]
        .map(([feature, row]) => ({ feature, tokens: row.tokens, agencies: row.emails.size }))
        .sort((a, b) => b.tokens - a.tokens),
      agenciesUsingMultipleTools,
    }
  }

  try {
    await ensureTokenLedgerSchema()
    if (isDatabaseConfigured()) {
      const rows = await getSql()`
        SELECT email, feature, status, tokens_delta, created_at
        FROM pio_token_ledger
        WHERE created_at >= ${startSec}
          AND created_at <= ${endSec}
          AND tokens_delta < 0
          AND status IN ('completed', 'held', 'adjusted')
      `
      const entries = (rows as Record<string, unknown>[]).map((row) => ({
        email: String(row.email),
        feature: String(row.feature) as TokenLedgerFeature,
        status: String(row.status) as TokenLedgerStatus,
        tokensDelta: Number(row.tokens_delta),
        createdAt: Number(row.created_at),
      }))
      return consume(entries as TokenLedgerEntry[])
    }
    const store = await readFileStore()
    return consume(store.entries)
  } catch (err) {
    console.warn("[pio-token-ledger] range summary failed:", err instanceof Error ? err.message : err)
    return { byFeature: [], agenciesUsingMultipleTools: 0 }
  }
}

export function contextOrUnknown(ctx?: TokenUsageContext | null): TokenUsageContext {
  return (
    ctx || {
      feature: "unknown",
      action: "unspecified",
    }
  )
}
