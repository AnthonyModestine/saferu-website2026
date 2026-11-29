/**
 * Durable admin action audit trail (Neon when configured; otherwise data/admin-audit.json).
 * Never log secrets or raw verification tokens.
 */

import { readFile, writeFile, mkdir } from "fs/promises"
import path from "path"
import { ensureSchema, getSql, isDatabaseConfigured } from "@/lib/db"

export type AdminAuditAction = "email_verify_manual"

export interface AdminAuditEntry {
  id: string
  action: AdminAuditAction
  adminEmail: string
  adminId: string
  targetEmail: string
  evidence: string
  createdAt: number
}

function dataDir(): string {
  return path.join(process.cwd(), "data")
}

function filePath(): string {
  return path.join(dataDir(), "admin-audit.json")
}

async function ensureAuditSchema(): Promise<void> {
  await ensureSchema()
  await getSql()`
    CREATE TABLE IF NOT EXISTS admin_audit_events (
      id TEXT PRIMARY KEY,
      action TEXT NOT NULL,
      admin_email TEXT NOT NULL,
      admin_id TEXT NOT NULL,
      target_email TEXT NOT NULL,
      evidence TEXT NOT NULL,
      created_at BIGINT NOT NULL
    )
  `
  await getSql()`CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_events (created_at DESC)`
}

export async function recordAdminAudit(entry: {
  action: AdminAuditAction
  adminEmail: string
  adminId: string
  targetEmail: string
  evidence: string
}): Promise<void> {
  const id = crypto.randomUUID()
  const createdAt = Math.floor(Date.now() / 1000)
  const targetEmail = entry.targetEmail.trim().toLowerCase()
  const evidence = entry.evidence.trim().slice(0, 500)
  if (!targetEmail || !evidence) return

  if (isDatabaseConfigured()) {
    await ensureAuditSchema()
    await getSql()`
      INSERT INTO admin_audit_events (id, action, admin_email, admin_id, target_email, evidence, created_at)
      VALUES (
        ${id},
        ${entry.action},
        ${entry.adminEmail.trim().toLowerCase()},
        ${entry.adminId},
        ${targetEmail},
        ${evidence},
        ${createdAt}
      )
    `
    return
  }

  let store: { events: AdminAuditEntry[] } = { events: [] }
  try {
    const raw = await readFile(filePath(), "utf-8")
    const parsed = JSON.parse(raw) as { events?: AdminAuditEntry[] }
    if (Array.isArray(parsed.events)) store = { events: parsed.events }
  } catch {
    // empty
  }
  store.events.push({
    id,
    action: entry.action,
    adminEmail: entry.adminEmail.trim().toLowerCase(),
    adminId: entry.adminId,
    targetEmail,
    evidence,
    createdAt,
  })
  await mkdir(dataDir(), { recursive: true })
  await writeFile(filePath(), JSON.stringify(store, null, 2), "utf-8")
}
