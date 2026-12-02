/**
 * Campaign publication / holiday-year helpers.
 * Year is derived from the campaign's intended publication window — never hardcoded.
 */

export type CampaignDateContext = {
  /** Resolved publication date used for holiday year math. */
  publicationDate: Date
  /** Short human label for planners / briefs (no secrets). */
  publicationWindowLabel: string
  /** Calendar year of the publication date (US Eastern). */
  publicationYear: number
  /**
   * Upcoming New Year's Day year relative to publication.
   * Late Nov/Dec 2026 → 2027; early Jan 2027 → 2027.
   */
  upcomingNewYearsYear: number
  /**
   * Compact prompt block. Instructs models to use correct holiday year
   * and avoid stamping a year on graphics unless it adds clear value.
   */
  promptBlock: string
}

const EASTERN = "America/New_York"

function easternParts(d: Date): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: EASTERN,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(d)
  const num = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value || "0")
  return { year: num("year"), month: num("month"), day: num("day") }
}

/**
 * Next occurrence of month/day on or after `from` (US Eastern calendar).
 * If that day already passed this year, return next year's occurrence.
 */
export function upcomingHolidayYear(
  holidayMonth: number,
  holidayDay: number,
  from: Date = new Date()
): number {
  const { year, month, day } = easternParts(from)
  if (month < holidayMonth) return year
  if (month > holidayMonth) return year + 1
  return day <= holidayDay ? year : year + 1
}

function thanksgivingDay(year: number): number {
  const first = new Date(Date.UTC(year, 10, 1))
  const offset = (4 - first.getUTCDay() + 7) % 7
  return 1 + offset + 21
}

/** Holidays whose date is already before `from` in the US Eastern calendar. */
export function passedHolidayNames(from: Date = new Date()): string[] {
  const { year, month, day } = easternParts(from)
  const today = month * 100 + day
  const holidays = [
    { name: "New Year's Day", month: 1, day: 1 },
    { name: "Valentine's Day", month: 2, day: 14 },
    { name: "Independence Day", month: 7, day: 4 },
    { name: "Halloween", month: 10, day: 31 },
    { name: "Thanksgiving", month: 11, day: thanksgivingDay(year) },
    { name: "Christmas", month: 12, day: 25 },
  ]
  return holidays.filter((holiday) => holiday.month * 100 + holiday.day < today).map((holiday) => holiday.name)
}

/**
 * New Year's Day year for campaigns planned around `from`.
 * Late Nov/Dec → next calendar year; early January still belongs to that
 * just-reached New Year's window (not the following year).
 */
export function upcomingNewYearsYear(from: Date = new Date()): number {
  const { year, month, day } = easternParts(from)
  if (month === 12) return year + 1
  if (month === 1 && day <= 7) return year
  return upcomingHolidayYear(1, 1, from)
}

/**
 * Best-effort parse of a weekLabel into a date.
 * Accepts ISO dates, "Week of Nov 30, 2026", "November 2026", etc.
 */
export function parseWeekLabelDate(weekLabel: string | undefined | null): Date | null {
  const raw = String(weekLabel || "").trim()
  if (!raw) return null

  const iso = raw.match(/(\d{4})-(\d{2})-(\d{2})/)
  if (iso) {
    const d = new Date(`${iso[1]}-${iso[2]}-${iso[3]}T12:00:00-05:00`)
    if (!Number.isNaN(d.getTime())) return d
  }

  const monthDayYear = raw.match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i
  )
  if (monthDayYear) {
    const d = new Date(`${monthDayYear[1]} ${monthDayYear[2]}, ${monthDayYear[3]} 12:00:00 GMT-0500`)
    if (!Number.isNaN(d.getTime())) return d
  }

  const monthYear = raw.match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{4})\b/i
  )
  if (monthYear) {
    const d = new Date(`${monthYear[1]} 15, ${monthYear[2]} 12:00:00 GMT-0500`)
    if (!Number.isNaN(d.getTime())) return d
  }

  const yearOnly = raw.match(/\b(20\d{2})\b/)
  if (yearOnly) {
    const d = new Date(`June 15, ${yearOnly[1]} 12:00:00 GMT-0500`)
    if (!Number.isNaN(d.getTime())) return d
  }

  return null
}

export function resolveCampaignPublicationDate(opts: {
  weekLabel?: string | null
  createdAt?: string | null
  now?: Date
}): Date {
  const fromLabel = parseWeekLabelDate(opts.weekLabel)
  if (fromLabel) return fromLabel
  if (opts.createdAt) {
    const d = new Date(opts.createdAt)
    if (!Number.isNaN(d.getTime())) return d
  }
  return opts.now ?? new Date()
}

export function buildCampaignDateContext(opts: {
  weekLabel?: string | null
  createdAt?: string | null
  now?: Date
}): CampaignDateContext {
  const publicationDate = resolveCampaignPublicationDate(opts)
  const { year, month } = easternParts(publicationDate)
  const monthName = new Intl.DateTimeFormat("en-US", {
    month: "long",
    timeZone: EASTERN,
  }).format(publicationDate)
  const nyeYear = upcomingNewYearsYear(publicationDate)
  const passed = passedHolidayNames(publicationDate)

  const publicationWindowLabel = `${monthName} ${year}`
  const promptBlock = [
    `DATE CONTEXT (campaign publication window): ${publicationWindowLabel}.`,
    `Upcoming New Year's Eve/Day for this campaign is ${nyeYear} (not a prior year).`,
    `Holiday/seasonal cues must match THIS publication window.`,
    passed.length > 0
      ? `These holidays are already past for this window. Do not write articles about them as if they are this week: ${passed.join(", ")}.`
      : "",
    `Do NOT stamp a calendar year on graphics unless the year adds clear, intentional value.`,
    `If numerals for New Year's appear at all, they must be ${nyeYear} — never a stale prior year.`,
  ]
    .filter(Boolean)
    .join(" ")

  return {
    publicationDate,
    publicationWindowLabel,
    publicationYear: year,
    upcomingNewYearsYear: nyeYear,
    promptBlock,
  }
}
