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
  shortLabel: string
  views: number
  uniqueIps: number
  priorYearViews: number
  yoyPercent: number | null
}

export type TrafficPageRow = {
  path: string
  views: number
  uniqueIps: number
  sharePercent: number
}

export type SiteTrafficReport = {
  views: number
  uniqueIps: number
  viewsWithoutIp: number
  priorYearViews: number
  yoyPercent: number | null
  series: TrafficPoint[]
  pages: TrafficPageRow[]
  visitors: {
    ip: string
    views: number
    lastSeen: number
    pages: { path: string; views: number }[]
  }[]
}

export type TrafficRange = {
  startMs: number
  endMs: number
  label: string
}

const EASTERN = "America/New_York"
const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

const easternPartsFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: EASTERN,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
})

const shortDateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: EASTERN,
})

const fullDateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: EASTERN,
})

const longMonthFormatter = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: EASTERN,
})

const shortMonthFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  year: "2-digit",
  timeZone: EASTERN,
})

export function normalizeSitePath(path: string | undefined | null): string {
  if (!path) return ""
  const trimmed = path.trim().split(/[?#]/)[0] || ""
  if (!trimmed.startsWith("/")) return ""
  if (trimmed === "/") return "/"
  const clean = trimmed.replace(/\/+$/, "")
  return clean || "/"
}

export function isPublicSitePath(path: string | undefined | null): boolean {
  const clean = normalizeSitePath(path)
  if (!clean) return false
  if (clean.startsWith("/admin") || clean.startsWith("/api") || clean.startsWith("/_next")) return false
  return true
}

function easternParts(ms: number) {
  const parts = easternPartsFormatter.formatToParts(new Date(ms))
  const get = (type: string) => parts.find((part) => part.type === type)?.value || ""
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
  }
}

/** Convert an Eastern local wall-clock timestamp to UTC epoch milliseconds. */
function easternWallTimeToUtcMs(year: number, month: number, day: number, hour = 0, minute = 0): number {
  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0)
  // Initial guess assumes UTC-5 (standard time)
  let guess = targetAsUtc + 5 * HOUR_MS
  for (let i = 0; i < 2; i++) {
    const p = easternParts(guess)
    const shownAsUtc = Date.UTC(
      Number(p.year),
      Number(p.month) - 1,
      Number(p.day),
      Number(p.hour),
      Number(p.minute),
      0,
      0
    )
    const diff = targetAsUtc - shownAsUtc
    if (diff === 0) break
    guess += diff
  }
  return guess
}

function weekStartFromDate(year: number, month: number, day: number): string {
  const noon = new Date(Date.UTC(year, month - 1, day, 16))
  const sinceMonday = (noon.getUTCDay() + 6) % 7
  noon.setUTCDate(noon.getUTCDate() - sinceMonday)
  const y = noon.getUTCFullYear()
  const m = String(noon.getUTCMonth() + 1).padStart(2, "0")
  const d = String(noon.getUTCDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

function weekStart(ms: number): string {
  const { year, month, day } = easternParts(ms)
  return weekStartFromDate(Number(year), Number(month), Number(day))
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

/**
 * Default time window tailored to each granularity so switching between
 * Hour / Day / Week / Month / Quarter / Year immediately displays a useful bar chart.
 */
export function defaultTrafficRange(grain: TrafficGrain, nowMs = Date.now()): TrafficRange {
  const p = easternParts(nowMs)
  const year = Number(p.year)
  const month = Number(p.month)
  const day = Number(p.day)

  if (grain === "hour") {
    const endHourStart = easternWallTimeToUtcMs(year, month, day, Number(p.hour), 0)
    return {
      startMs: endHourStart - 23 * HOUR_MS,
      endMs: nowMs,
      label: "Last 24 hours",
    }
  }

  if (grain === "day") {
    const d = new Date(Date.UTC(year, month - 1, day, 16))
    d.setUTCDate(d.getUTCDate() - 29)
    return {
      startMs: easternWallTimeToUtcMs(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 0, 0),
      endMs: nowMs,
      label: "Last 30 days",
    }
  }

  if (grain === "week") {
    const currentWeekMonday = weekStartFromDate(year, month, day)
    const [wy, wm, wd] = currentWeekMonday.split("-").map(Number)
    const d = new Date(Date.UTC(wy, wm - 1, wd, 16))
    d.setUTCDate(d.getUTCDate() - 11 * 7)
    return {
      startMs: easternWallTimeToUtcMs(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 0, 0),
      endMs: nowMs,
      label: "Last 12 weeks",
    }
  }

  if (grain === "month") {
    const d = new Date(Date.UTC(year, month - 1 - 11, 1, 16))
    return {
      startMs: easternWallTimeToUtcMs(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 0, 0),
      endMs: nowMs,
      label: "Last 12 months",
    }
  }

  if (grain === "quarter") {
    const currentQuarterIndex = Math.ceil(month / 3) - 1 // 0..3
    const totalQuarters = year * 4 + currentQuarterIndex - 7
    const startYear = Math.floor(totalQuarters / 4)
    const startQuarterMonth = (totalQuarters % 4) * 3 + 1
    return {
      startMs: easternWallTimeToUtcMs(startYear, startQuarterMonth, 1, 0, 0),
      endMs: nowMs,
      label: "Last 8 quarters",
    }
  }

  // year
  return {
    startMs: easternWallTimeToUtcMs(year - 4, 1, 1, 0, 0),
    endMs: nowMs,
    label: "Last 5 years",
  }
}

/** Parse YYYY-MM-DD custom start/end dates in Eastern time with safe fallbacks. */
export function parseCustomTrafficRange(
  startDate: string | null | undefined,
  endDate: string | null | undefined,
  grain: TrafficGrain,
  nowMs = Date.now()
): TrafficRange {
  const datePattern = /^(\d{4})-(\d{2})-(\d{2})$/
  const startMatch = startDate?.trim().match(datePattern)
  const endMatch = endDate?.trim().match(datePattern)

  if (!startMatch && !endMatch) {
    return defaultTrafficRange(grain, nowMs)
  }

  const fallback = defaultTrafficRange(grain, nowMs)
  const startMs = startMatch
    ? easternWallTimeToUtcMs(Number(startMatch[1]), Number(startMatch[2]), Number(startMatch[3]), 0, 0)
    : fallback.startMs

  let endMs = nowMs
  if (endMatch) {
    // End of that Eastern calendar day (23:59:59.999)
    const nextDay = new Date(Date.UTC(Number(endMatch[1]), Number(endMatch[2]) - 1, Number(endMatch[3]) + 1, 16))
    endMs =
      easternWallTimeToUtcMs(
        nextDay.getUTCFullYear(),
        nextDay.getUTCMonth() + 1,
        nextDay.getUTCDate(),
        0,
        0
      ) - 1
  }

  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs > endMs) {
    return fallback
  }

  return {
    startMs,
    endMs,
    label: `${fullDateFormatter.format(new Date(startMs))} – ${fullDateFormatter.format(new Date(endMs))}`,
  }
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
  if (grain === "week") {
    const shifted = shiftDateYear(period)
    const [y, m, d] = shifted.split("-").map(Number)
    return weekStartFromDate(y, m, d)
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
  return shortDateFormatter.format(new Date(Date.UTC(year, month - 1, day, 16)))
}

function fullDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number)
  return fullDateFormatter.format(new Date(Date.UTC(year, month - 1, day, 16)))
}

function periodLabel(period: string, grain: TrafficGrain): string {
  if (grain === "hour") {
    const [date, hour] = period.split(" ")
    return `${shortDate(date)}, ${clockHour(hour)}`
  }
  if (grain === "day") return fullDate(period)
  if (grain === "week") return `Week of ${fullDate(period)}`
  if (grain === "month") {
    const [year, month] = period.split("-").map(Number)
    return longMonthFormatter.format(new Date(Date.UTC(year, month - 1, 15, 16)))
  }
  if (grain === "quarter") {
    const [year, quarter] = period.split("-Q")
    return `Q${quarter} ${year}`
  }
  return period
}

function periodShortLabel(period: string, grain: TrafficGrain): string {
  if (grain === "hour") {
    const [, hour] = period.split(" ")
    return clockHour(hour)
  }
  if (grain === "day") return shortDate(period)
  if (grain === "week") return shortDate(period)
  if (grain === "month") {
    const [year, month] = period.split("-").map(Number)
    return shortMonthFormatter.format(new Date(Date.UTC(year, month - 1, 15, 16)))
  }
  if (grain === "quarter") {
    const [year, quarter] = period.split("-Q")
    return `Q${quarter} '${year.slice(-2)}`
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

export function periodKeysInRange(startMs: number, endMs: number, grain: TrafficGrain): string[] {
  if (endMs < startMs) return []
  const keys: string[] = []
  const seen = new Set<string>()
  const push = (key: string) => {
    if (!seen.has(key)) {
      seen.add(key)
      keys.push(key)
    }
  }

  if (grain === "hour") {
    // Cap at 14 days (336 hours) to keep custom wide ranges responsive
    const effectiveStart = Math.max(startMs, endMs - 14 * DAY_MS)
    for (let cursor = effectiveStart; cursor <= endMs; cursor += HOUR_MS) {
      push(trafficPeriodKey(cursor, "hour"))
    }
    push(trafficPeriodKey(endMs, "hour"))
    return keys
  }

  const startParts = easternParts(startMs)
  const endParts = easternParts(endMs)

  if (grain === "day") {
    const cursor = new Date(Date.UTC(Number(startParts.year), Number(startParts.month) - 1, Number(startParts.day), 16))
    const endKey = `${endParts.year}-${endParts.month}-${endParts.day}`
    for (let i = 0; i < 4000; i++) {
      const y = cursor.getUTCFullYear()
      const m = String(cursor.getUTCMonth() + 1).padStart(2, "0")
      const d = String(cursor.getUTCDate()).padStart(2, "0")
      const key = `${y}-${m}-${d}`
      push(key)
      if (key >= endKey) break
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    }
    return keys
  }

  if (grain === "week") {
    const startWeek = weekStart(startMs)
    const endWeek = weekStart(endMs)
    const [wy, wm, wd] = startWeek.split("-").map(Number)
    const cursor = new Date(Date.UTC(wy, wm - 1, wd, 16))
    for (let i = 0; i < 600; i++) {
      const y = cursor.getUTCFullYear()
      const m = String(cursor.getUTCMonth() + 1).padStart(2, "0")
      const d = String(cursor.getUTCDate()).padStart(2, "0")
      const key = `${y}-${m}-${d}`
      push(key)
      if (key >= endWeek) break
      cursor.setUTCDate(cursor.getUTCDate() + 7)
    }
    return keys
  }

  if (grain === "month") {
    let y = Number(startParts.year)
    let m = Number(startParts.month)
    const endY = Number(endParts.year)
    const endM = Number(endParts.month)
    for (let i = 0; i < 240; i++) {
      push(`${y}-${String(m).padStart(2, "0")}`)
      if (y > endY || (y === endY && m >= endM)) break
      m += 1
      if (m > 12) {
        m = 1
        y += 1
      }
    }
    return keys
  }

  if (grain === "quarter") {
    let y = Number(startParts.year)
    let q = Math.ceil(Number(startParts.month) / 3)
    const endY = Number(endParts.year)
    const endQ = Math.ceil(Number(endParts.month) / 3)
    for (let i = 0; i < 120; i++) {
      push(`${y}-Q${q}`)
      if (y > endY || (y === endY && q >= endQ)) break
      q += 1
      if (q > 4) {
        q = 1
        y += 1
      }
    }
    return keys
  }

  // year
  const startY = Number(startParts.year)
  const endY = Number(endParts.year)
  for (let y = startY; y <= endY; y++) {
    push(String(y))
  }
  return keys
}

export function buildSiteTrafficReport(opts: {
  events: SitePageView[]
  startMs: number
  endMs: number
  grain: TrafficGrain
}): SiteTrafficReport {
  const currentViewsByPeriod = new Map<string, number>()
  const currentIpsByPeriod = new Map<string, Set<string>>()
  const priorViewsByPeriod = new Map<string, number>()
  const pageStats = new Map<string, { views: number; ips: Set<string> }>()
  const visitors = new Map<string, { views: number; lastSeen: number; pages: Map<string, number> }>()

  const priorStart = new Date(opts.startMs)
  priorStart.setFullYear(priorStart.getFullYear() - 1)
  const priorEnd = new Date(opts.endMs)
  priorEnd.setFullYear(priorEnd.getFullYear() - 1)
  const priorStartMs = priorStart.getTime()
  const priorEndMs = priorEnd.getTime()

  let views = 0
  let priorYearViews = 0
  let viewsWithoutIp = 0
  const currentIps = new Set<string>()

  for (const event of opts.events) {
    const cleanPath = normalizeSitePath(event.path) || "/"

    if (event.createdAt >= priorStartMs && event.createdAt <= priorEndMs) {
      priorYearViews += 1
      const priorKey = trafficPeriodKey(event.createdAt, opts.grain)
      priorViewsByPeriod.set(priorKey, (priorViewsByPeriod.get(priorKey) || 0) + 1)
    }

    if (event.createdAt < opts.startMs || event.createdAt > opts.endMs) continue

    views += 1
    const key = trafficPeriodKey(event.createdAt, opts.grain)
    currentViewsByPeriod.set(key, (currentViewsByPeriod.get(key) || 0) + 1)

    const recordedIp = isRecordedIp(event.ip)
    if (recordedIp) {
      currentIps.add(event.ip)
      const periodIps = currentIpsByPeriod.get(key) || new Set<string>()
      periodIps.add(event.ip)
      currentIpsByPeriod.set(key, periodIps)
    } else {
      viewsWithoutIp += 1
    }

    const pageEntry = pageStats.get(cleanPath) || { views: 0, ips: new Set<string>() }
    pageEntry.views += 1
    if (recordedIp) pageEntry.ips.add(event.ip)
    pageStats.set(cleanPath, pageEntry)

    if (!recordedIp) continue
    const visitor = visitors.get(event.ip) || {
      views: 0,
      lastSeen: 0,
      pages: new Map<string, number>(),
    }
    visitor.views += 1
    visitor.lastSeen = Math.max(visitor.lastSeen, event.createdAt)
    visitor.pages.set(cleanPath, (visitor.pages.get(cleanPath) || 0) + 1)
    visitors.set(event.ip, visitor)
  }

  const series = periodKeysInRange(opts.startMs, opts.endMs, opts.grain).map((period) => {
    const current = currentViewsByPeriod.get(period) || 0
    const prior = priorViewsByPeriod.get(priorYearPeriod(period, opts.grain)) || 0
    return {
      period,
      label: periodLabel(period, opts.grain),
      shortLabel: periodShortLabel(period, opts.grain),
      views: current,
      uniqueIps: currentIpsByPeriod.get(period)?.size || 0,
      priorYearViews: prior,
      yoyPercent: yoyPercent(current, prior),
    }
  })

  return {
    views,
    uniqueIps: currentIps.size,
    viewsWithoutIp,
    priorYearViews,
    yoyPercent: yoyPercent(views, priorYearViews),
    series,
    pages: [...pageStats.entries()]
      .map(([path, stat]) => ({
        path,
        views: stat.views,
        uniqueIps: stat.ips.size,
        sharePercent: views > 0 ? Math.round((stat.views / views) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.views - a.views || a.path.localeCompare(b.path))
      .slice(0, 50),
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
