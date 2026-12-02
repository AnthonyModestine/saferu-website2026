const EASTERN = "America/New_York"

const MONTHS: { name: string; number: number; pattern: RegExp }[] = [
  { name: "January", number: 1, pattern: /\bjanuary\b/i },
  { name: "February", number: 2, pattern: /\bfebruary\b/i },
  { name: "March", number: 3, pattern: /\bmarch\b/i },
  { name: "April", number: 4, pattern: /\bapril\b/i },
  { name: "May", number: 5, pattern: /\bMay\b/ },
  { name: "June", number: 6, pattern: /\bjune\b/i },
  { name: "July", number: 7, pattern: /\bjuly\b/i },
  { name: "August", number: 8, pattern: /\baugust\b/i },
  { name: "September", number: 9, pattern: /\bseptember\b/i },
  { name: "October", number: 10, pattern: /\boctober\b/i },
  { name: "November", number: 11, pattern: /\bnovember\b/i },
  { name: "December", number: 12, pattern: /\bdecember\b/i },
]

const SEASONS = ["winter", "spring", "summer", "fall"] as const
type SeasonName = (typeof SEASONS)[number]

const SEASON_CUES: Record<SeasonName, RegExp> = {
  winter: /\b(winter|blizzard|snowstorm|ice storm|fireplace|christmas|hanukkah|kwanzaa)\b/i,
  spring: /\b(spring storms?|tornado season)\b/i,
  summer:
    /\b(summer|heat\s*wave|heatstroke|cook-?outs?|bbq|barbecues?|barbeques?|grills?|grilling|pool|hurricane season|fourth of july|independence day)\b/i,
  fall: /\b(autumn|fall foliage|halloween|thanksgiving|back[\s-]to[\s-]school)\b/i,
}

export function easternMonth(date: Date): { year: number; month: number; monthName: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: EASTERN,
    year: "numeric",
    month: "numeric",
  }).formatToParts(date)
  const value = (type: string) => parts.find((part) => part.type === type)?.value || ""
  const monthName = new Intl.DateTimeFormat("en-US", {
    timeZone: EASTERN,
    month: "long",
  }).format(date)
  return { year: Number(value("year")), month: Number(value("month")), monthName }
}

export function seasonName(month: number): SeasonName {
  if (month === 12 || month <= 2) return "winter"
  if (month <= 5) return "spring"
  if (month <= 8) return "summer"
  return "fall"
}

function monthDistance(a: number, b: number): number {
  const diff = Math.abs(a - b)
  return Math.min(diff, 12 - diff)
}

function seasonDistance(a: SeasonName, b: SeasonName): number {
  const diff = Math.abs(SEASONS.indexOf(a) - SEASONS.indexOf(b))
  return Math.min(diff, 4 - diff)
}

export function seasonLockLine(date: Date): string {
  const { year, month, monthName } = easternMonth(date)
  const season = seasonName(month)
  return `This week is ${monthName} ${year}, ${season}. Write only for ${monthName}. whyThisWeek must explain this week in ${monthName}, not a different month. Do not borrow another season from a source. A June grill or summer cookout article is wrong in December, and a winter-holiday article is wrong in June.`
}

/** Why this article does not belong to `now`, or null when it does. */
export function offSeasonReason(text: string, now: Date): string | null {
  const { month, monthName } = easternMonth(now)
  const season = seasonName(month)
  const named = MONTHS.find((item) => item.pattern.test(text) && monthDistance(item.number, month) > 1)
  if (named) {
    return `This week is ${monthName}, not ${named.name}.`
  }
  for (const cue of SEASONS) {
    if (cue === season || seasonDistance(cue, season) < 2) continue
    if (SEASON_CUES[cue].test(text)) {
      return `This week is ${monthName} ${season}, not ${cue}.`
    }
  }
  return null
}

export function campaignTimingText(campaign: {
  title?: string
  summary?: string
  whyThisWeek?: string
  timingReason?: string
  relevantEvent?: string
  creativeBrief?: { holidaySeasonalContext?: string }
  posts?: { topic?: string; headline?: string; message?: string; caption?: string }[]
}): string {
  return [
    campaign.title,
    campaign.summary,
    campaign.whyThisWeek,
    campaign.timingReason,
    campaign.relevantEvent,
    campaign.creativeBrief?.holidaySeasonalContext,
    ...(campaign.posts || []).flatMap((post) => [post.topic, post.headline, post.message, post.caption]),
  ]
    .filter(Boolean)
    .join("\n")
}
