import "server-only"

import { mkdir, readFile, writeFile } from "fs/promises"
import path from "path"
import { ensureSchema, getSql, isDatabaseConfigured } from "@/lib/db"
import {
  buildSiteTrafficReport,
  isPublicSitePath,
  type SitePageView,
  type SiteTrafficReport,
  type TrafficGrain,
} from "@/lib/site-traffic"

export type StoredTrafficReport = SiteTrafficReport & {
  olderContentViews: number
  trackingStartedAt: number | null
  comparisonReady: boolean
}

const STORE_PATH = path.join(process.cwd(), "data", "site-page-views.json")
const FILE_CAP = 20000
const QUERY_CAP = 200000

function newId(): string {
  return `view_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

async function readFileViews(): Promise<SitePageView[]> {
  try {
    const raw = await readFile(STORE_PATH, "utf8")
    const data = JSON.parse(raw) as { views?: SitePageView[] }
    return Array.isArray(data.views) ? data.views : []
  } catch {
    return []
  }
}

async function writeFileViews(views: SitePageView[]): Promise<void> {
  await mkdir(path.dirname(STORE_PATH), { recursive: true })
  await writeFile(STORE_PATH, JSON.stringify({ views: views.slice(-FILE_CAP) }), "utf8")
}

export async function recordSitePageView(opts: { path?: string | null; ip?: string | null }): Promise<void> {
  const pagePath = opts.path?.trim().slice(0, 300) || ""
  if (!isPublicSitePath(pagePath)) return
  const ip = (opts.ip || "unknown").trim().slice(0, 80) || "unknown"
  const createdAt = Date.now()
  if (isDatabaseConfigured()) {
    await ensureSchema()
    await getSql()`
      INSERT INTO site_page_views (id, path, ip, created_at)
      VALUES (${newId()}, ${pagePath}, ${ip}, ${createdAt})
    `
    return
  }
  const views = await readFileViews()
  views.push({ path: pagePath, ip, createdAt })
  await writeFileViews(views)
}

export async function getSiteTrafficReport(opts: {
  startMs: number
  endMs: number
  grain: TrafficGrain
}): Promise<StoredTrafficReport> {
  const priorStart = new Date(opts.startMs)
  priorStart.setFullYear(priorStart.getFullYear() - 1)
  const from = priorStart.getTime()
  const trackingStartedAt = await firstTrackedVisit()
  const [events, olderContentViews] = await Promise.all([
    loadViews(from, opts.endMs),
    countOlderContentViews(opts.startMs, opts.endMs, trackingStartedAt ?? opts.endMs + 1),
  ])
  const report = buildSiteTrafficReport({
    events,
    startMs: opts.startMs,
    endMs: opts.endMs,
    grain: opts.grain,
  })
  const comparisonReady = trackingStartedAt != null && trackingStartedAt <= from
  return {
    ...report,
    priorYearViews: comparisonReady ? report.priorYearViews : 0,
    yoyPercent: comparisonReady ? report.yoyPercent : null,
    series: comparisonReady
      ? report.series
      : report.series.map((point) => ({ ...point, priorYearViews: 0, yoyPercent: null })),
    olderContentViews,
    trackingStartedAt,
    comparisonReady,
  }
}

async function firstTrackedVisit(): Promise<number | null> {
  if (!isDatabaseConfigured()) {
    const views = await readFileViews()
    if (!views.length) return null
    return views.reduce((earliest, view) => Math.min(earliest, view.createdAt), views[0]!.createdAt)
  }
  await ensureSchema()
  const rows = await getSql()`SELECT MIN(created_at) AS first_at FROM site_page_views`
  return rows[0]?.first_at == null ? null : Number(rows[0].first_at)
}

async function countOlderContentViews(startMs: number, endMs: number, beforeMs: number): Promise<number> {
  if (!isDatabaseConfigured()) return 0
  await ensureSchema()
  const rows = await getSql()`
    SELECT COUNT(*)::int AS total
    FROM content_events
    WHERE event_type = 'page_view'
      AND path IS NOT NULL
      AND created_at >= ${startMs}
      AND created_at <= ${endMs}
      AND created_at < ${beforeMs}
  `
  return Number(rows[0]?.total || 0)
}

async function loadViews(startMs: number, endMs: number): Promise<SitePageView[]> {
  if (isDatabaseConfigured()) {
    await ensureSchema()
    const rows = await getSql()`
      SELECT path, ip, created_at
      FROM site_page_views
      WHERE created_at >= ${startMs} AND created_at <= ${endMs}
      ORDER BY created_at ASC
      LIMIT ${QUERY_CAP}
    `
    return rows.map((row) => ({
      path: String(row.path || "/"),
      ip: String(row.ip || "unknown"),
      createdAt: Number(row.created_at),
    }))
  }
  const views = await readFileViews()
  return views.filter((view) => view.createdAt >= startMs && view.createdAt <= endMs).slice(0, QUERY_CAP)
}
