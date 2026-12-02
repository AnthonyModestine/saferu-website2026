import "server-only"

import { mkdir, readFile, writeFile } from "fs/promises"
import path from "path"
import { ensureSchema, getSql, isDatabaseConfigured } from "@/lib/db"
import { deliverOutreach } from "@/lib/outreach-send"

const FILE_PATH = path.join(process.cwd(), "data", "admin-outreach-sends.json")

export type OutreachJob = {
  id: string
  subject: string
  message: string
  sendAll: boolean
  contactIds: string[]
  sendAt: number
  status: "scheduled" | "sending" | "sent" | "failed"
  createdAt: number
  sentAt?: number
  sentCount: number
  failedCount: number
  error?: string
}

type FileStore = { jobs: OutreachJob[] }

function newId(): string {
  return `out_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

function asIds(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String).filter(Boolean)
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown
      return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : []
    } catch {
      return []
    }
  }
  return []
}

function fromRow(row: Record<string, unknown>): OutreachJob {
  const status = String(row.status || "scheduled")
  return {
    id: String(row.id),
    subject: String(row.subject || ""),
    message: String(row.message || ""),
    sendAll: row.send_all === true || row.sendAll === true,
    contactIds: asIds(row.contact_ids ?? row.contactIds),
    sendAt: Number(row.send_at ?? row.sendAt),
    status: status === "sending" || status === "sent" || status === "failed" ? status : "scheduled",
    createdAt: Number(row.created_at ?? row.createdAt),
    sentAt: row.sent_at || row.sentAt ? Number(row.sent_at ?? row.sentAt) : undefined,
    sentCount: Number(row.sent_count ?? row.sentCount ?? 0),
    failedCount: Number(row.failed_count ?? row.failedCount ?? 0),
    error: row.error ? String(row.error) : undefined,
  }
}

async function readFileStore(): Promise<FileStore> {
  try {
    const raw = await readFile(FILE_PATH, "utf-8")
    const data = JSON.parse(raw) as FileStore
    return Array.isArray(data.jobs) ? data : { jobs: [] }
  } catch {
    return { jobs: [] }
  }
}

async function writeFileStore(store: FileStore): Promise<void> {
  await mkdir(path.dirname(FILE_PATH), { recursive: true })
  await writeFile(FILE_PATH, JSON.stringify(store, null, 2), "utf-8")
}

export async function scheduleOutreach(opts: {
  subject: string
  message: string
  sendAll: boolean
  ids?: string[]
  sendAt: number
}): Promise<OutreachJob> {
  const job: OutreachJob = {
    id: newId(),
    subject: opts.subject,
    message: opts.message,
    sendAll: opts.sendAll,
    contactIds: opts.sendAll ? [] : [...new Set(opts.ids || [])],
    sendAt: opts.sendAt,
    status: "scheduled",
    createdAt: Date.now(),
    sentCount: 0,
    failedCount: 0,
  }
  if (isDatabaseConfigured()) {
    await ensureSchema()
    await getSql()`
      INSERT INTO admin_outreach_sends (
        id, subject, message, send_all, contact_ids, send_at, status, created_at
      ) VALUES (
        ${job.id},
        ${job.subject},
        ${job.message},
        ${job.sendAll},
        ${JSON.stringify(job.contactIds)},
        ${job.sendAt},
        ${job.status},
        ${job.createdAt}
      )
    `
    return job
  }
  const store = await readFileStore()
  store.jobs.push(job)
  await writeFileStore(store)
  return job
}

export async function listOutreachJobs(): Promise<OutreachJob[]> {
  if (isDatabaseConfigured()) {
    await ensureSchema()
    const rows = await getSql()`
      SELECT id, subject, message, send_all, contact_ids, send_at, status, created_at,
             sent_at, sent_count, failed_count, error
      FROM admin_outreach_sends
      WHERE status = 'scheduled'
         OR sent_at > ${Date.now() - 7 * 24 * 60 * 60 * 1000}
      ORDER BY send_at ASC
      LIMIT 40
    `
    return (rows as Record<string, unknown>[]).map(fromRow)
  }
  const store = await readFileStore()
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000
  return store.jobs
    .filter((job) => job.status === "scheduled" || (job.sentAt || 0) > cutoff)
    .sort((a, b) => a.sendAt - b.sendAt)
    .slice(0, 40)
}

export async function cancelOutreach(id: string): Promise<boolean> {
  if (isDatabaseConfigured()) {
    await ensureSchema()
    const rows = await getSql()`
      DELETE FROM admin_outreach_sends
      WHERE id = ${id} AND status = 'scheduled'
      RETURNING id
    `
    return (rows as unknown[]).length > 0
  }
  const store = await readFileStore()
  const before = store.jobs.length
  store.jobs = store.jobs.filter((job) => !(job.id === id && job.status === "scheduled"))
  if (store.jobs.length === before) return false
  await writeFileStore(store)
  return true
}

async function claimDue(now: number): Promise<OutreachJob[]> {
  if (isDatabaseConfigured()) {
    await ensureSchema()
    const staleBefore = now - 20 * 60 * 1000
    await getSql()`
      UPDATE admin_outreach_sends
      SET status = 'failed', error = 'The send was interrupted.', sent_at = ${now}
      WHERE status = 'sending' AND COALESCE(started_at, created_at) < ${staleBefore}
    `
    const rows = await getSql()`
      UPDATE admin_outreach_sends
      SET status = 'sending', started_at = ${now}
      WHERE status = 'scheduled' AND send_at <= ${now}
      RETURNING id, subject, message, send_all, contact_ids, send_at, status, created_at
    `
    return (rows as Record<string, unknown>[]).map(fromRow)
  }
  const store = await readFileStore()
  const due = store.jobs.filter((job) => job.status === "scheduled" && job.sendAt <= now)
  for (const job of due) job.status = "sending"
  await writeFileStore(store)
  return due
}

async function finishJob(
  id: string,
  result: { sent: number; failed: number; errors: string[] }
): Promise<void> {
  const now = Date.now()
  const status = result.sent > 0 && result.failed === 0 ? "sent" : result.sent > 0 ? "sent" : "failed"
  const error = result.errors[0]
  if (isDatabaseConfigured()) {
    await getSql()`
      UPDATE admin_outreach_sends
      SET status = ${status},
          sent_at = ${now},
          sent_count = ${result.sent},
          failed_count = ${result.failed},
          error = ${error || null}
      WHERE id = ${id}
    `
    return
  }
  const store = await readFileStore()
  const job = store.jobs.find((item) => item.id === id)
  if (job) {
    job.status = status
    job.sentAt = now
    job.sentCount = result.sent
    job.failedCount = result.failed
    job.error = error
    await writeFileStore(store)
  }
}

export async function processDueOutreach(): Promise<{ processed: number; sent: number }> {
  const due = await claimDue(Date.now())
  let sent = 0
  for (const job of due) {
    try {
      const result = await deliverOutreach({
        subject: job.subject,
        message: job.message,
        sendAll: job.sendAll,
        ids: job.contactIds,
      })
      await finishJob(job.id, result)
      sent += result.sent
    } catch (err) {
      await finishJob(job.id, {
        sent: 0,
        failed: 1,
        errors: [err instanceof Error ? err.message : "Send failed"],
      })
    }
  }
  return { processed: due.length, sent }
}
