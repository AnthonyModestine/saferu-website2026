import { visitorLocationLabel } from "@/lib/ip-location"

export type TrafficGrain = "hour" | "day" | "week" | "month" | "quarter" | "year"

export type SitePageView = {
  path: string
  ip: string
  createdAt: number
  city?: string | null
  country?: string | null
}

export const VISITOR_VISIT_CAP = 200

export type VisitorDetail = {
  ip: string
  city: string | null
  country: string | null
  locationLabel: string
  visits: { path: string; createdAt: number }[]
  truncated: boolean
}

export type TrafficPoint = {
  period: string
  label: string
  views: number
  uniqueIps: number
  priorYearViews: number
  yoyPercent: number | null
}

export type SiteTrafficReport = {
  views: number
  uniqueIps: number
  viewsWithoutIp: number
  priorYearViews: number
  yoyPercent: number | null
  series: TrafficPoint[]
  pages: { path: string; views: number }[]
  visitors: {
    ip: string
    views: number
    lastSeen: number
    pages: { path: string; views: number }[]
  }[]
}

const EASTERN = "America/New_York"

export function isPublicSitePath(path: string | undefined | null): boolean {
  if (!path || !path.startsWith("/")) return false
  if (path.startsWith("/admin") || path.startsWith("/api") || path.startsWith("/_next")) return false
  return true
}

function easternParts(ms: number) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: EASTERN,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms))
  const get = (type: string) => parts.find((part) => part.type === type)?.value || ""
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
  }
}

function weekStart(ms: number): string {
  const { year, month, day } = easternParts(ms)
  const noon = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), 16))
  const sinceMonday = (noon.getUTCDay() + 6) % 7
  noon.setUTCDate(noon.getUTCDate() - sinceMonday)
  const y = noon.getUTCFullYear()
  const m = String(noon.getUTCMonth() + 1).padStart(2, "0")
  const d = String(noon.getUTCDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

export function trafficPeriodKey(ms: number, grain: TrafficGrain): string {
  const parts = easternParts(ms)
  if (grain === "hour") return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}`
  if (grain === "day") return `${parts.year}-${parts.month}-${parts.day}`
  if (grain === "week") return weekStart(ms)
  if (grain === "month") return `${parts.year}-${parts.month}`
  if (grain === "quarter") return `${parts.year}-Q${Math.ceil(Number(parts.month) / 3)}`
  return parts.year
}

function shiftDateYear(date: string): string {
  const [year, month, day] = date.split("-").map(Number)
  const shifted = new Date(Date.UTC(year - 1, month - 1, day))
  if (shifted.getUTCMonth() !== month - 1) {
    const last = new Date(Date.UTC(year - 1, month, 0))
    return `${last.getUTCFullYear()}-${String(last.getUTCMonth() + 1).padStart(2, "0")}-${String(last.getUTCDate()).padStart(2, "0")}`
  }
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}-${String(shifted.getUTCDate()).padStart(2, "0")}`
}

export function priorYearPeriod(period: string, grain: TrafficGrain): string {
  if (grain === "year") return String(Number(period) - 1)
  if (grain === "quarter") {
    const [year, quarter] = period.split("-Q")
    return `${Number(year) - 1}-Q${quarter}`
  }
  if (grain === "month") {
    const [year, month] = period.split("-")
    return `${Number(year) - 1}-${month}`
  }
  if (grain === "hour") {
    const [date, hour] = period.split(" ")
    return `${shiftDateYear(date)} ${hour}`
  }
  return shiftDateYear(period)
}

function yoyPercent(current: number, prior: number): number | null {
  if (prior <= 0) return current > 0 ? null : 0
  return Math.round(((current - prior) / prior) * 100)
}

function clockHour(hour: string): string {
  const value = Number(hour)
  const suffix = value >= 12 ? "PM" : "AM"
  const hour12 = value % 12 || 12
  return `${hour12} ${suffix}`
}

function shortDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number)
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: EASTERN,
  }).format(new Date(Date.UTC(year, month - 1, day, 16)))
}

function periodLabel(period: string, grain: TrafficGrain): string {
  if (grain === "hour") {
    const [date, hour] = period.split(" ")
    return `${shortDate(date)}, ${clockHour(hour)}`
  }
  if (grain === "day") return shortDate(period)
  if (grain === "week") return `Week of ${shortDate(period)}`
  if (grain === "month") {
    const [year, month] = period.split("-").map(Number)
    return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: EASTERN }).format(
      new Date(Date.UTC(year, month - 1, 15, 16))
    )
  }
  if (grain === "quarter") {
    const [year, quarter] = period.split("-Q")
    return `Q${quarter} ${year}`
  }
  return period
}

export function pageLabel(path: string): string {
  if (!path || path === "/") return "Home"
  const parts = path.split("/").filter(Boolean)
  const last = decodeURIComponent(parts[parts.length - 1] || "Page")
  return last.replace(/[-_]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase())
}

export function buildVisitorDetail(opts: {
  ip: string
  events: SitePageView[]
  location?: { city?: string | null; country?: string | null }
}): VisitorDetail {
  const sorted = [...opts.events].sort((a, b) => b.createdAt - a.createdAt)
  let city = opts.location?.city?.trim() || ""
  let country = opts.location?.country?.trim() || ""
  for (const event of sorted) {
    if (!city && event.city?.trim()) city = event.city.trim()
    if (!country && event.country?.trim()) country = event.country.trim()
    if (city && country) break
  }
  const place = { city: city || null, country: country || null }
  return {
    ip: opts.ip,
    ...place,
    locationLabel: visitorLocationLabel({ ip: opts.ip, ...place }),
    visits: sorted.slice(0, VISITOR_VISIT_CAP).map((event) => ({
      path: event.path,
      createdAt: event.createdAt,
    })),
    truncated: sorted.length > VISITOR_VISIT_CAP,
  }
}

export function isRecordedIp(ip: string | undefined | null): boolean {
  const value = ip?.trim()
  return Boolean(value && value !== "unknown")
}

function periodKeysInRange(startMs: number, endMs: number, grain: TrafficGrain): string[] {
  const keys: string[] = []
  const seen = new Set<string>()
  const step = grain === "hour" ? 60 * 60 * 1000 : 24 * 60 * 60 * 1000
  for (let cursor = startMs; cursor <= endMs; cursor += step) {
    const key = trafficPeriodKey(cursor, grain)
    if (!seen.has(key)) {
      seen.add(key)
      keys.push(key)
    }
  }
  const endKey = trafficPeriodKey(endMs, grain)
  if (!seen.has(endKey)) keys.push(endKey)
  if (grain === "hour" && keys.length > 24 * 14) return keys.slice(-24 * 14)
  return keys
}

export function buildSiteTrafficReport(opts: {
  events: SitePageView[]
  startMs: number
  endMs: number
  grain: TrafficGrain
}): SiteTrafficReport {
  const viewsByPeriod = new Map<string, number>()
  const ipsByPeriod = new Map<string, Set<string>>()
  const pageCounts = new Map<string, number>()
  const visitors = new Map<string, { views: number; lastSeen: number; pages: Map<string, number> }>()
  let views = 0
  let viewsWithoutIp = 0
  const currentIps = new Set<string>()

  for (const event of opts.events) {
    const key = trafficPeriodKey(event.createdAt, opts.grain)
    viewsByPeriod.set(key, (viewsByPeriod.get(key) || 0) + 1)
    const ips = ipsByPeriod.get(key) || new Set<string>()
    if (isRecordedIp(event.ip)) ips.add(event.ip)
    ipsByPeriod.set(key, ips)

    if (event.createdAt < opts.startMs || event.createdAt > opts.endMs) continue
    views += 1
    if (isRecordedIp(event.ip)) currentIps.add(event.ip)
    else viewsWithoutIp += 1
    pageCounts.set(event.path, (pageCounts.get(event.path) || 0) + 1)
    if (!isRecordedIp(event.ip)) continue
    const visitor = visitors.get(event.ip) || {
      views: 0,
      lastSeen: 0,
      pages: new Map<string, number>(),
    }
    visitor.views += 1
    visitor.lastSeen = Math.max(visitor.lastSeen, event.createdAt)
    visitor.pages.set(event.path, (visitor.pages.get(event.path) || 0) + 1)
    visitors.set(event.ip, visitor)
  }

  const series = periodKeysInRange(opts.startMs, opts.endMs, opts.grain).map((period) => {
    const current = viewsByPeriod.get(period) || 0
    const priorYearViews = viewsByPeriod.get(priorYearPeriod(period, opts.grain)) || 0
    return {
      period,
      label: periodLabel(period, opts.grain),
      views: current,
      uniqueIps: ipsByPeriod.get(period)?.size || 0,
      priorYearViews,
      yoyPercent: yoyPercent(current, priorYearViews),
    }
  })

  const priorStart = new Date(opts.startMs)
  priorStart.setFullYear(priorStart.getFullYear() - 1)
  const priorEnd = new Date(opts.endMs)
  priorEnd.setFullYear(priorEnd.getFullYear() - 1)
  const priorYearViews = opts.events.filter(
    (event) => event.createdAt >= priorStart.getTime() && event.createdAt <= priorEnd.getTime()
  ).length

  return {
    views,
    uniqueIps: currentIps.size,
    viewsWithoutIp,
    priorYearViews,
    yoyPercent: yoyPercent(views, priorYearViews),
    series,
    pages: [...pageCounts.entries()]
      .map(([path, count]) => ({ path, views: count }))
      .sort((a, b) => b.views - a.views)
      .slice(0, 30),
    visitors: [...visitors.entries()]
      .map(([ip, visitor]) => ({
        ip,
        views: visitor.views,
        lastSeen: visitor.lastSeen,
        pages: [...visitor.pages.entries()]
          .map(([path, count]) => ({ path, views: count }))
          .sort((a, b) => b.views - a.views)
          .slice(0, 8),
      }))
      .sort((a, b) => b.views - a.views || b.lastSeen - a.lastSeen)
      .slice(0, 50),
  }
}
