/**
 * Press Center release-date + incident-date helpers (pure; no server-only imports).
 *
 * D-3: the release date must be the agency's LOCAL calendar date. `new Date().toISOString()`
 *      is UTC and rolls to "tomorrow" every evening in US time zones, so we resolve "today"
 *      in an IANA time zone instead (agency zone → state zone → America/New_York).
 * D-1: when no incident date is supplied, copy must not present the release date as when
 *      the incident happened. Matching clauses are rewritten to neutral timing.
 */

export const DEFAULT_RELEASE_TIME_ZONE = "America/New_York"

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
]
const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

/** Primary IANA zone per US state (multi-zone states use the zone covering most residents). */
const STATE_TIME_ZONES: Record<string, string> = {
  CT: "America/New_York", DE: "America/New_York", DC: "America/New_York", FL: "America/New_York",
  GA: "America/New_York", IN: "America/Indiana/Indianapolis", KY: "America/New_York", ME: "America/New_York",
  MD: "America/New_York", MA: "America/New_York", MI: "America/Detroit", NH: "America/New_York",
  NJ: "America/New_York", NY: "America/New_York", NC: "America/New_York", OH: "America/New_York",
  PA: "America/New_York", RI: "America/New_York", SC: "America/New_York", VT: "America/New_York",
  VA: "America/New_York", WV: "America/New_York",
  AL: "America/Chicago", AR: "America/Chicago", IL: "America/Chicago", IA: "America/Chicago",
  KS: "America/Chicago", LA: "America/Chicago", MN: "America/Chicago", MS: "America/Chicago",
  MO: "America/Chicago", NE: "America/Chicago", ND: "America/Chicago", OK: "America/Chicago",
  SD: "America/Chicago", TN: "America/Chicago", TX: "America/Chicago", WI: "America/Chicago",
  CO: "America/Denver", ID: "America/Boise", MT: "America/Denver", NM: "America/Denver",
  UT: "America/Denver", WY: "America/Denver", AZ: "America/Phoenix",
  CA: "America/Los_Angeles", NV: "America/Los_Angeles", OR: "America/Los_Angeles", WA: "America/Los_Angeles",
  AK: "America/Anchorage", HI: "Pacific/Honolulu",
}

export function isValidIanaTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value.trim() })
    return true
  } catch {
    return false
  }
}

export type TimeZoneSource = "agency" | "state" | "default"

export type TimeZoneInput = {
  /** Explicit agency IANA zone (e.g. "America/Chicago"), if the product ever supplies one. */
  timeZone?: string
  agency?: Record<string, unknown>
  state?: string
}

/**
 * Resolve the agency's time zone: explicit agency zone → US state zone → America/New_York.
 */
export function resolveReleaseTimeZone(input: TimeZoneInput = {}): { timeZone: string; source: TimeZoneSource } {
  const explicit = [input.timeZone, input.agency?.timeZone, input.agency?.timezone].find(isValidIanaTimeZone)
  if (explicit) return { timeZone: explicit.trim(), source: "agency" }
  const state = String(input.state || "").trim().toUpperCase()
  const fromState = STATE_TIME_ZONES[state]
  if (fromState && isValidIanaTimeZone(fromState)) return { timeZone: fromState, source: "state" }
  return { timeZone: DEFAULT_RELEASE_TIME_ZONE, source: "default" }
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T12:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

/** Calendar date (YYYY-MM-DD) of `now` as seen in `timeZone` — never the UTC date. */
export function localIsoDate(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now)
  const get = (type: string) => parts.find((p) => p.type === type)?.value || ""
  return `${get("year")}-${get("month")}-${get("day")}`
}

/** "November 28, 2026" for an ISO calendar date, independent of the server's time zone. */
export function formatIsoDateDisplay(iso: string): string {
  if (!isValidIsoDate(iso)) return ""
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    year: "numeric",
    month: "long",
    day: "numeric",
  })
}

export type ResolvedReleaseDate = {
  iso: string
  display: string
  timeZone: string
  timeZoneSource: TimeZoneSource
  /** "supplied" = agency picked the date; "local_today" = defaulted to today in the agency zone. */
  source: "supplied" | "local_today"
}

/**
 * Supplied release dates (calendar strings from the date picker) are used verbatim — no
 * time-zone shift. Otherwise default to today's date in the agency's zone.
 */
export function resolveReleaseDate(
  payload: TimeZoneInput & { releaseDate?: string },
  now: Date = new Date()
): ResolvedReleaseDate {
  const tz = resolveReleaseTimeZone(payload)
  const supplied = String(payload.releaseDate || "").trim()
  const supplyValid = isValidIsoDate(supplied)
  const iso = supplyValid ? supplied : localIsoDate(now, tz.timeZone)
  return {
    iso,
    display: formatIsoDateDisplay(iso),
    timeZone: tz.timeZone,
    timeZoneSource: tz.source,
    source: supplyValid ? "supplied" : "local_today",
  }
}

/** Best-effort parse of "November 28, 2026", "Nov. 28, 2026", or "2026-11-28" → ISO. */
export function parseDateDisplayToIso(value: string): string | null {
  const text = String(value || "").trim()
  if (isValidIsoDate(text)) return text
  const m = text.match(/^(?:[A-Za-z]+,\s+)?([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/)
  if (!m) return null
  const idx = MONTHS.findIndex(
    (name, i) => name.toLowerCase() === m[1].toLowerCase() || MONTH_ABBR[i].toLowerCase() === m[1].toLowerCase()
  )
  if (idx < 0) return null
  const iso = `${m[3]}-${String(idx + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}`
  return isValidIsoDate(iso) ? iso : null
}

/**
 * Display form for a dateline / release date: "2026-11-28" or "Nov. 28, 2026" → "November 28, 2026".
 * Unparseable values are returned trimmed and unchanged so nothing is silently dropped.
 */
export function formatReleaseDateDisplay(value: string | null | undefined): string {
  const text = String(value ?? "").trim()
  if (!text) return ""
  const iso = parseDateDisplayToIso(text)
  return iso ? formatIsoDateDisplay(iso) || text : text
}

/**
 * Replace machine-style ISO dates ("2026-11-28") in public copy with the long form
 * ("November 28, 2026"). Only real calendar dates that stand alone are touched, so case numbers
 * ("2026-11-28-001"), URL paths and invalid dates are left alone.
 */
export function humanizeIsoDates(text: string): { text: string; changed: boolean } {
  const source = String(text ?? "")
  if (!source) return { text: source, changed: false }
  let changed = false
  const next = source.replace(
    /(?<![\w/\-.])(\d{4}-\d{2}-\d{2})(?![\w/\-]|\.\d)/g,
    (match, iso: string) => {
      const display = formatIsoDateDisplay(iso)
      if (!display) return match
      changed = true
      return display
    }
  )
  return changed ? { text: next, changed } : { text: source, changed: false }
}

// ---------------------------------------------------------------------------
// D-1: invented incident date
// ---------------------------------------------------------------------------

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/** Regex source matching every common written form of the given ISO calendar date. */
function dateFormsSource(iso: string): string | null {
  if (!isValidIsoDate(iso)) return null
  const [y, m, d] = iso.split("-").map(Number)
  const month = `(?:${MONTHS[m - 1]}|${MONTH_ABBR[m - 1]}\\.?)`
  const day = `0?${d}(?:st|nd|rd|th)?(?!\\d)`
  const year = `(?:,?\\s+${y}(?!\\d))?`
  const yy = String(y).slice(2)
  return [
    `${month}\\s+${day}${year}`,
    escapeRe(iso),
    `0?${m}/0?${d}/(?:${y}|${yy})(?!\\d)`,
  ]
    .map((s) => `(?:${s})`)
    .join("|")
}

const WEEKDAY_PREFIX = `(?:(?:${WEEKDAYS.join("|")}),?\\s+)?`

export type IncidentDateGuardInput = {
  releaseIso: string
  incidentDate?: string
  /** Everything the agency typed; if the release date appears here it is agency-supplied, not invented. */
  agencySuppliedText?: string
}

export function textMentionsReleaseDate(text: string, releaseIso: string): boolean {
  const forms = dateFormsSource(releaseIso)
  if (!forms) return false
  return new RegExp(`\\b(?:${forms})`, "i").test(text)
}

/**
 * Rewrite clauses that present the release date as the incident date:
 *   "On November 28, 2026, police responded to…"  → "Police responded to…"
 *   "Officers responded on November 28, 2026 to…" → "Officers responded to…"
 * Returns the original text if nothing matched.
 */
export function neutralizeReleaseDateAsIncidentDate(
  text: string,
  releaseIso: string
): { text: string; changed: boolean } {
  const forms = dateFormsSource(releaseIso)
  if (!forms || !text) return { text, changed: false }
  const dateGroup = `(?:${forms})`

  const leading = new RegExp(
    `(^|[.!?]["”’']?\\s+)on\\s+${WEEKDAY_PREFIX}${dateGroup}\\s*,?\\s*(\\S)`,
    "gi"
  )
  const mid = new RegExp(`(,?)\\s+on\\s+${WEEKDAY_PREFIX}${dateGroup}(,?)`, "gi")

  let replaced = false
  let out = text.replace(leading, (_m, boundary: string, first: string) => {
    replaced = true
    return `${boundary}${first.toUpperCase()}`
  })
  out = out.replace(mid, (match, lead: string, trail: string, offset: number, whole: string) => {
    replaced = true
    const next = whole.slice(offset + match.length, offset + match.length + 1)
    if (next === "" || /[.;:!?]/.test(next)) return ""
    return lead || trail ? "," : ""
  })
  // Nothing was rewritten: return the text untouched (never flatten paragraph breaks or emit a
  // false "rewrote timing language" note).
  if (!replaced) return { text, changed: false }
  // Tidy only spaces/tabs — newlines carry paragraph structure (Facebook posts, community requests).
  out = out.replace(/[ \t]{2,}/g, " ").replace(/[ \t]+([,.;:])/g, "$1")
  return { text: out, changed: out !== text }
}

export const INVENTED_INCIDENT_DATE_NOTE =
  "SaferU rewrote timing language that used the release date as the incident date. No incident date was supplied — add the actual date if you want it stated."

export const INVENTED_INCIDENT_DATE_REVIEW_NOTE =
  "SaferU noted timing language that may treat the release date as the incident date. No incident date was supplied — review before publishing."

type GuardPackage = {
  bodyParagraphs: string[]
  facebook: string
  x: string
  talkingPoints: string[]
  assistanceRequest: string
}

/**
 * Apply the D-1 guard to a generated package. No-op when an incident date was supplied or the
 * agency's own notes mention the release date. Never touches safety rails (names, addresses…).
 */
export function guardInventedIncidentDate<T extends GuardPackage>(
  pkg: T,
  input: IncidentDateGuardInput
): { package: T; notes: string[]; rewritten: boolean; stillSuspect: boolean } {
  const none = { package: pkg, notes: [] as string[], rewritten: false, stillSuspect: false }
  if (input.incidentDate?.trim()) return none
  if (!isValidIsoDate(input.releaseIso)) return none
  if (input.agencySuppliedText && textMentionsReleaseDate(input.agencySuppliedText, input.releaseIso)) return none

  let changed = false
  const fix = (value: string): string => {
    const r = neutralizeReleaseDateAsIncidentDate(value, input.releaseIso)
    // Never blank a field: keep the original if the rewrite would empty it.
    if (r.changed && /[A-Za-z0-9]/.test(r.text)) {
      changed = true
      return r.text
    }
    return value
  }
  const next: T = {
    ...pkg,
    bodyParagraphs: pkg.bodyParagraphs.map(fix),
    facebook: fix(pkg.facebook),
    x: fix(pkg.x),
    talkingPoints: pkg.talkingPoints.map(fix),
    assistanceRequest: fix(pkg.assistanceRequest),
  }
  const remaining = [next.bodyParagraphs.join(" ")].some((t) =>
    new RegExp(`\\bon\\s+${WEEKDAY_PREFIX}(?:${dateFormsSource(input.releaseIso)})`, "i").test(t)
  )
  const notes: string[] = []
  if (changed) notes.push(INVENTED_INCIDENT_DATE_NOTE)
  if (remaining) notes.push(INVENTED_INCIDENT_DATE_REVIEW_NOTE)
  return { package: next, notes, rewritten: changed, stillSuspect: remaining }
}
