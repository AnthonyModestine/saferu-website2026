/**
 * Unseen member signups for the admin sidebar.
 * Cleared when the Members page is opened.
 */

import { mkdir, readFile, writeFile } from "fs/promises"
import path from "path"
import { ensureSchema, getSql, isDatabaseConfigured } from "@/lib/db"

const FILE_PATH = path.join(process.cwd(), "data", "admin-member-alerts.json")

type Alert = { memberId: string; createdAt: number; seenAt: number | null }

async function readFileAlerts(): Promise<Alert[]> {
  try {
    const raw = await readFile(FILE_PATH, "utf-8")
    const data = JSON.parse(raw) as { alerts?: Alert[] }
    return Array.isArray(data.alerts) ? data.alerts : []
  } catch {
    return []
  }
}

async function writeFileAlerts(alerts: Alert[]): Promise<void> {
  await mkdir(path.dirname(FILE_PATH), { recursive: true })
  await writeFile(FILE_PATH, JSON.stringify({ alerts }, null, 2), "utf-8")
}

export async function noteNewMember(memberId: string): Promise<void> {
  const id = memberId.trim()
  if (!id) return
  const createdAt = Math.floor(Date.now() / 1000)
  try {
    if (isDatabaseConfigured()) {
      await ensureSchema()
      await getSql()`
        INSERT INTO admin_member_alerts (member_id, created_at, seen_at)
        VALUES (${id}, ${createdAt}, NULL)
        ON CONFLICT (member_id) DO NOTHING
      `
      return
    }
    const alerts = await readFileAlerts()
    if (alerts.some((alert) => alert.memberId === id)) return
    alerts.push({ memberId: id, createdAt, seenAt: null })
    await writeFileAlerts(alerts)
  } catch (err) {
    console.error("[admin-member-alerts] could not note new member", err)
  }
}

export async function countUnseenMembers(): Promise<number> {
  try {
    if (isDatabaseConfigured()) {
      await ensureSchema()
      const rows = await getSql()`
        SELECT COUNT(*)::int AS count FROM admin_member_alerts WHERE seen_at IS NULL
      `
      return Number((rows as { count: number }[])[0]?.count ?? 0)
    }
    const alerts = await readFileAlerts()
    return alerts.filter((alert) => alert.seenAt == null).length
  } catch (err) {
    console.error("[admin-member-alerts] could not count unseen members", err)
    return 0
  }
}

export async function listUnseenMemberIds(): Promise<string[]> {
  try {
    if (isDatabaseConfigured()) {
      await ensureSchema()
      const rows = await getSql()`
        SELECT member_id FROM admin_member_alerts WHERE seen_at IS NULL
      `
      return (rows as { member_id: string }[]).map((row) => row.member_id)
    }
    const alerts = await readFileAlerts()
    return alerts.filter((alert) => alert.seenAt == null).map((alert) => alert.memberId)
  } catch (err) {
    console.error("[admin-member-alerts] could not list unseen members", err)
    return []
  }
}

export async function markMembersSeen(): Promise<void> {
  const seenAt = Math.floor(Date.now() / 1000)
  try {
    if (isDatabaseConfigured()) {
      await ensureSchema()
      await getSql()`
        UPDATE admin_member_alerts SET seen_at = ${seenAt} WHERE seen_at IS NULL
      `
      return
    }
    const alerts = await readFileAlerts()
    let changed = false
    for (const alert of alerts) {
      if (alert.seenAt == null) {
        alert.seenAt = seenAt
        changed = true
      }
    }
    if (changed) await writeFileAlerts(alerts)
  } catch (err) {
    console.error("[admin-member-alerts] could not mark members seen", err)
  }
}
