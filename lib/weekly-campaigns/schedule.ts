/**
 * Eastern Time schedule helpers. America/New_York follows daylight saving time.
 * Vercel Hobby schedules in that timezone start within a 15-minute window.
 */

export type EasternParts = {
  year: number
  month: number
  day: number
  hour: number
  weekday: string
}

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
}

export function easternParts(date: Date): EasternParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(date)
  const get = (type: string) => parts.find((part) => part.type === type)?.value || ""
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    hour: Number(get("hour")),
    weekday: get("weekday"),
  }
}

/** Monday date (YYYY-MM-DD) of the Eastern Time week containing `date`. */
export function weekKeyFor(date = new Date()): string {
  const parts = easternParts(date)
  const noon = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 16))
  const weekday = noon.getUTCDay()
  const sinceMonday = (weekday + 6) % 7
  noon.setUTCDate(noon.getUTCDate() - sinceMonday)
  const year = noon.getUTCFullYear()
  const month = String(noon.getUTCMonth() + 1).padStart(2, "0")
  const day = String(noon.getUTCDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

export function isMondayNineAmHour(date = new Date()): boolean {
  const parts = easternParts(date)
  return parts.weekday === "Mon" && parts.hour === 9
}

/** Monday 9:00 AM through 8:59 PM Eastern — resume window for an in-progress week. */
export function isMondayWorkWindow(date = new Date()): boolean {
  const parts = easternParts(date)
  return parts.weekday === "Mon" && parts.hour >= 9 && parts.hour <= 20
}

export function nextMondayNineLabel(date = new Date()): string {
  const parts = easternParts(date)
  const monday = weekKeyFor(date)
  const weekday = WEEKDAY_INDEX[parts.weekday]
  const beforeThisMondayStart = weekday === 1 && parts.hour < 9
  if (beforeThisMondayStart) {
    return `Monday ${monday} at 9:00 AM Eastern`
  }
  const [year, month, day] = monday.split("-").map(Number)
  const next = new Date(Date.UTC(year, month - 1, day + 7, 16))
  const label = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(next.getUTCDate()).padStart(2, "0")}`
  return `Monday ${label} at 9:00 AM Eastern`
}

export type AutomationDecision = "start" | "resume" | "skip"

export function decideAutomationAction(opts: {
  enabled: boolean
  manual: boolean
  now?: Date
  phase: string
  weekKey: string | null
  weekBatchExists: boolean
  weekBatchIncomplete: boolean
}): AutomationDecision {
  const now = opts.now ?? new Date()
  const onThisWeek = opts.weekKey === weekKeyFor(now)
  const active =
    opts.phase === "planning" || opts.phase === "rendering" || opts.phase === "editorial"
  // Generate now should plan the current week even if last week's worker is still marked running.
  if (opts.manual && !opts.weekBatchExists && !onThisWeek) return "start"
  if (active && (onThisWeek || opts.weekBatchExists)) return "resume"
  if (opts.weekBatchIncomplete && opts.weekBatchExists && (opts.manual || isMondayWorkWindow(now)))
    return "resume"
  if (opts.weekBatchExists) return "skip"
  if (!opts.enabled && !opts.manual) return "skip"
  if (opts.manual || isMondayNineAmHour(now)) return "start"
  return "skip"
}
