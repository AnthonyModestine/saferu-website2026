import "server-only"

import { mkdir, readFile, writeFile } from "fs/promises"
import path from "path"
import { ensureSchema, getSql, isDatabaseConfigured } from "@/lib/db"

const ROW_ID = "default"
const FILE_PATH = path.join(process.cwd(), "data", "weekly-campaign-automation.json")

export type CampaignAutomationPhase =
  | "idle"
  | "planning"
  | "rendering"
  | "editorial"
  | "complete"
  | "stopped"
  | "failed"

export type CampaignUsage = {
  textCalls: number
  imageCalls: number
  corrections: number
  failures: number
  estimatedUsd: number
  models: string[]
}

export type CampaignAutomationState = {
  enabled: boolean
  phase: CampaignAutomationPhase
  weekKey: string | null
  batchId: string | null
  lastError: string | null
  lastSuccessAt: string | null
  lastSuccessWeekKey: string | null
  startedAt: string | null
  updatedAt: string
  postsCompleted: number
  postsFailed: number
  /** Consecutive graphic attempts that returned no usable image. Resets on success. */
  consecutiveGraphicFailures: number
  planAttempts: number
  usage: CampaignUsage
  reviewSummary: string | null
  stopReason: string | null
}

export function defaultAutomationState(): CampaignAutomationState {
  return {
    enabled: true,
    phase: "idle",
    weekKey: null,
    batchId: null,
    lastError: null,
    lastSuccessAt: null,
    lastSuccessWeekKey: null,
    startedAt: null,
    updatedAt: new Date().toISOString(),
    postsCompleted: 0,
    postsFailed: 0,
    consecutiveGraphicFailures: 0,
    planAttempts: 0,
    usage: {
      textCalls: 0,
      imageCalls: 0,
      corrections: 0,
      failures: 0,
      estimatedUsd: 0,
      models: [],
    },
    reviewSummary: null,
    stopReason: null,
  }
}

function normalize(raw: Partial<CampaignAutomationState> | null | undefined): CampaignAutomationState {
  const base = defaultAutomationState()
  if (!raw || typeof raw !== "object") return base
  const consecutive = Number(raw.consecutiveGraphicFailures)
  return {
    ...base,
    ...raw,
    enabled: raw.enabled !== false,
    consecutiveGraphicFailures:
      Number.isFinite(consecutive) && consecutive > 0 ? Math.floor(consecutive) : 0,
    usage: { ...base.usage, ...(raw.usage || {}) },
  }
}

async function readFileState(): Promise<CampaignAutomationState> {
  try {
    const raw = await readFile(FILE_PATH, "utf-8")
    return normalize(JSON.parse(raw) as CampaignAutomationState)
  } catch {
    return defaultAutomationState()
  }
}

async function writeFileState(state: CampaignAutomationState): Promise<void> {
  await mkdir(path.dirname(FILE_PATH), { recursive: true })
  await writeFile(FILE_PATH, JSON.stringify(state, null, 2), "utf-8")
}

export async function loadAutomation(): Promise<CampaignAutomationState> {
  if (!isDatabaseConfigured()) return readFileState()
  await ensureSchema()
  const sql = getSql()
  const rows = await sql`
    SELECT payload FROM weekly_campaign_automation WHERE id = ${ROW_ID} LIMIT 1
  `
  const row = (rows as { payload: CampaignAutomationState }[])[0]
  if (!row) {
    const state = defaultAutomationState()
    await sql`
      INSERT INTO weekly_campaign_automation (id, payload)
      VALUES (${ROW_ID}, ${JSON.stringify(state)}::jsonb)
      ON CONFLICT (id) DO NOTHING
    `
    return state
  }
  return normalize(row.payload)
}

export async function acquireAutomationLock(): Promise<
  { state: CampaignAutomationState; token: string } | null
> {
  const token = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
  const expires = new Date(Date.now() + 4 * 60 * 1000).toISOString()
  if (!isDatabaseConfigured()) {
    const state = await readFileState()
    const lock = (state as CampaignAutomationState & { lockExpiresAt?: string }).lockExpiresAt
    if (lock && Date.parse(lock) > Date.now()) return null
    const next = { ...state, lockToken: token, lockExpiresAt: expires }
    await writeFileState(next as CampaignAutomationState)
    return { state, token }
  }
  await ensureSchema()
  const sql = getSql()
  await loadAutomation()
  const rows = await sql`
    UPDATE weekly_campaign_automation
    SET lock_token = ${token},
        lock_expires_at = ${expires}::timestamptz,
        updated_at = NOW()
    WHERE id = ${ROW_ID}
      AND (lock_expires_at IS NULL OR lock_expires_at < NOW())
    RETURNING payload
  `
  const row = (rows as { payload: CampaignAutomationState }[])[0]
  if (!row) return null
  return { state: normalize(row.payload), token }
}

export async function commitAutomation(
  token: string,
  state: CampaignAutomationState
): Promise<boolean> {
  const next = { ...state, updatedAt: new Date().toISOString() }
  if (!isDatabaseConfigured()) {
    const current = await readFileState()
    const held = (current as CampaignAutomationState & { lockToken?: string }).lockToken
    if (held && held !== token) return false
    await writeFileState(next)
    return true
  }
  const sql = getSql()
  const rows = await sql`
    UPDATE weekly_campaign_automation
    SET payload = ${JSON.stringify(next)}::jsonb,
        lock_token = NULL,
        lock_expires_at = NULL,
        updated_at = NOW()
    WHERE id = ${ROW_ID} AND lock_token = ${token}
    RETURNING id
  `
  return (rows as { id: string }[]).length > 0
}
