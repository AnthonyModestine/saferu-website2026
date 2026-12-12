import "server-only"

import { mkdir, readFile, writeFile } from "fs/promises"
import path from "path"
import { ensureSchema, getSql, isDatabaseConfigured } from "@/lib/db"
import { isLookupIp, lookupIpLocation, type IpPlace } from "@/lib/ip-location"
import {
  buildSiteTrafficReport,
  buildVisitorDetail,
  isPublicSitePath,
  normalizeSitePath,
  VISITOR_VISIT_CAP,
  type SitePageView,
  type SiteTrafficReport,
  type TrafficGrain,
  type VisitorDetail,
} from "@/lib/site-traffic"

export type StoredTrafficReport = SiteTrafficReport & {
  olderContentViews: number
  trackingStartedAt: number | null
  comparisonReady: boolean
}

const STORE_PATH = path.join(process.cwd(), "data", "site-page-views.json")
const FILE_CAP = 20000
const QUERY_CAP = 200000
const LOCATION_MISS_TTL_MS = 24 * 60 * 60 * 1000

type StoredIpLocation = IpPlace & {
  ip: string
  found: boolean
  lookedUpAt: number
}

type FileStore = {
  views: SitePageView[]
  locations: StoredIpLocation[]
}

function newId(): string {
  return `view_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

async function readFileStore(): Promise<FileStore> {
  try {
    const raw = await readFile(STORE_PATH, "utf8")
    const data = JSON.parse(raw) as { views?: SitePageView[]; locations?: StoredIpLocation[] }
    return {
      views: Array.isArray(data.views) ? data.views : [],
      locations: Array.isArray(data.locations) ? data.locations : [],
    }
  } catch {
    return { views: [], locations: [] }
  }
}

async function writeFileStore(store: FileStore): Promise<void> {
  await mkdir(path.dirname(STORE_PATH), { recursive: true })
  await writeFile(
    STORE_PATH,
    JSON.stringify({ views: store.views.slice(-FILE_CAP), locations: store.locations }),
    "utf8"
  )
}

async function rememberIpLocation(ip: string, place: IpPlace, found: boolean): Promise<void> {
  const lookedUpAt = Date.now()
  if (isDatabaseConfigured()) {
    await ensureSchema()
    await getSql()`
      INSERT INTO site_ip_locations (ip, city, country, found, looked_up_at)
      VALUES (${ip}, ${place.city}, ${place.country}, ${found}, ${lookedUpAt})
      ON CONFLICT (ip) DO UPDATE SET
        city = COALESCE(EXCLUDED.city, site_ip_locations.city),
        country = COALESCE(EXCLUDED.country, site_ip_locations.country),
        found = site_ip_locations.found OR EXCLUDED.found,
        looked_up_at = EXCLUDED.looked_up_at
    `
    return
  }
  const store = await readFileStore()
  const existing = store.locations.find((row) => row.ip === ip)
  if (existing) {
    existing.city = place.city || existing.city
    existing.country = place.country || existing.country
    existing.found = existing.found || found
    existing.lookedUpAt = lookedUpAt
  } else {
    store.locations.push({ ip, city: place.city, country: place.country, found, lookedUpAt })
  }
  await writeFileStore(store)
}

async function readCachedLocation(ip: string): Promise<StoredIpLocation | null> {
  if (isDatabaseConfigured()) {
    await ensureSchema()
    const rows = await getSql()`
      SELECT ip, city, country, found, looked_up_at
      FROM site_ip_locations
      WHERE ip = ${ip}
      LIMIT 1
    `
    const row = rows[0]
    if (!row) return null
    return {
      ip: String(row.ip),
      city: row.city ? String(row.city) : null,
      country: row.country ? String(row.country) : null,
      found: row.found === true || row.found === "t" || row.found === "true",
      lookedUpAt: Number(row.looked_up_at),
    }
  }
  const store = await readFileStore()
  return store.locations.find((row) => row.ip === ip) || null
}

async function resolveIpLocation(ip: string, known: IpPlace): Promise<IpPlace> {
  if (known.city || known.country) return known
  if (!isLookupIp(ip)) return { city: null, country: null }
  const cached = await readCachedLocation(ip)
  if (cached?.found && (cached.city || cached.country)) {
    return { city: cached.city, country: cached.country }
  }
  if (cached && !cached.found && Date.now() - cached.lookedUpAt < LOCATION_MISS_TTL_MS) {
    return { city: null, country: null }
  }
  try {
    const lookedUp = await lookupIpLocation(ip)
    if (!lookedUp) {
      await rememberIpLocation(ip, { city: null, country: null }, false)
      return { city: null, country: null }
    }
    await rememberIpLocation(ip, lookedUp, true)
    return lookedUp
  } catch (err) {
    console.error("[site-traffic] ip location", err)
    return { city: null, country: null }
  }
}

export async function recordSitePageView(opts: {
  path?: string | null
  ip?: string | null
  city?: string | null
  country?: string | null
}): Promise<void> {
  const pagePath = normalizeSitePath(opts.path).slice(0, 300)
  if (!isPublicSitePath(pagePath)) return
  const ip = (opts.ip || "unknown").trim().slice(0, 80) || "unknown"
  const city = opts.city?.trim().slice(0, 80) || null
  const country = opts.country?.trim().slice(0, 80) || null
  const createdAt = Date.now()
  if (isDatabaseConfigured()) {
    await ensureSchema()
    await getSql()`
      INSERT INTO site_page_views (id, path, ip, created_at, city, country)
      VALUES (${newId()}, ${pagePath}, ${ip}, ${createdAt}, ${city}, ${country})
    `
  } else {
    const store = await readFileStore()
    store.views.push({ path: pagePath, ip, createdAt, city, country })
    await writeFileStore(store)
  }
  if (city || country) {
    try {
      await rememberIpLocation(ip, { city, country }, true)
    } catch (err) {
      console.error("[site-traffic] save ip location", err)
    }
  }
}

export async function getSiteTrafficReport(opts: {
  startMs: number
  endMs: number
  grain: TrafficGrain
}): Promise<StoredTrafficReport> {
  const priorStart = new Date(opts.startMs)
  priorStart.setFullYear(priorStart.getFullYear() - 1)
  const priorEnd = new Date(opts.endMs)
  priorEnd.setFullYear(priorEnd.getFullYear() - 1)
  const priorStartMs = priorStart.getTime()
  const priorEndMs = priorEnd.getTime()

  const trackingStartedAt = await firstTrackedVisit()
  const comparisonReady = trackingStartedAt != null && trackingStartedAt <= priorStartMs
  const shouldLoadPrior = trackingStartedAt != null && trackingStartedAt <= priorEndMs

  const [currentEvents, priorEvents, olderContentViews] = await Promise.all([
    loadViews(opts.startMs, opts.endMs),
    shouldLoadPrior ? loadViews(priorStartMs, priorEndMs) : Promise.resolve<SitePageView[]>([]),
    countOlderContentViews(opts.startMs, opts.endMs, trackingStartedAt ?? opts.endMs + 1),
  ])

  const events = priorEvents.length > 0 ? [...priorEvents, ...currentEvents] : currentEvents
  const report = buildSiteTrafficReport({
    events,
    startMs: opts.startMs,
    endMs: opts.endMs,
    grain: opts.grain,
  })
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

export async function getVisitorDetail(opts: {
  ip: string
  startMs: number
  endMs: number
}): Promise<VisitorDetail> {
  const ip = opts.ip.trim().slice(0, 80)
  const events = await loadVisitorViews(ip, opts.startMs, opts.endMs)
  const known = events.reduce<IpPlace>(
    (place, event) => ({
      city: place.city || event.city || null,
      country: place.country || event.country || null,
    }),
    { city: null, country: null }
  )
  const location = await resolveIpLocation(ip, known)
  return buildVisitorDetail({ ip, events, location })
}

async function firstTrackedVisit(): Promise<number | null> {
  if (!isDatabaseConfigured()) {
    const views = (await readFileStore()).views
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

function viewFromRow(row: { path?: unknown; ip?: unknown; created_at?: unknown; city?: unknown; country?: unknown }): SitePageView {
  return {
    path: String(row.path || "/"),
    ip: String(row.ip || "unknown"),
    createdAt: Number(row.created_at),
    city: row.city ? String(row.city) : null,
    country: row.country ? String(row.country) : null,
  }
}

async function loadVisitorViews(ip: string, startMs: number, endMs: number): Promise<SitePageView[]> {
  if (isDatabaseConfigured()) {
    await ensureSchema()
    const rows = await getSql()`
      SELECT path, ip, created_at, city, country
      FROM site_page_views
      WHERE ip = ${ip} AND created_at >= ${startMs} AND created_at <= ${endMs}
      ORDER BY created_at DESC
      LIMIT ${VISITOR_VISIT_CAP + 1}
    `
    return rows.map((row) => viewFromRow(row))
  }
  const views = (await readFileStore()).views
  return views
    .filter((view) => view.ip === ip && view.createdAt >= startMs && view.createdAt <= endMs)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, VISITOR_VISIT_CAP + 1)
}

async function loadViews(startMs: number, endMs: number): Promise<SitePageView[]> {
  if (isDatabaseConfigured()) {
    await ensureSchema()
    const rows = await getSql()`
      SELECT path, ip, created_at, city, country
      FROM site_page_views
      WHERE created_at >= ${startMs} AND created_at <= ${endMs}
      ORDER BY created_at DESC
      LIMIT ${QUERY_CAP}
    `
    return rows.map((row) => viewFromRow(row))
  }
  const views = (await readFileStore()).views
  return views
    .filter((view) => view.createdAt >= startMs && view.createdAt <= endMs)
    .slice(-QUERY_CAP)
}
