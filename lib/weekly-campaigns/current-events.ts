export type NationalCurrentEvent = {
  title: string
  summary: string
  whyThisWeek: string
  kind: "weather" | "warning" | "awareness" | "holiday"
  sourceName: string
  sourceUrl: string
  audience: "police" | "fire" | "emergency_management" | "general"
}

const KINDS = new Set<NationalCurrentEvent["kind"]>(["weather", "warning", "awareness", "holiday"])
const AUDIENCES = new Set<NationalCurrentEvent["audience"]>([
  "police",
  "fire",
  "emergency_management",
  "general",
])

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function sourceUrl(value: unknown): string {
  const raw = text(value)
  if (!/^https?:\/\//i.test(raw)) return ""
  try {
    return new URL(raw).toString()
  } catch {
    return ""
  }
}

/** What to look up before any weekly article is written. */
export function nationalCurrentEventsPrompt(dateContext: string): string {
  return `You are SaferU's researcher for weekly public-safety articles used by police, fire, and emergency management agencies across the United States.

TODAY
${dateContext}

Search official sources for what agencies should actually be posting this week. Look for:
- Weather that is happening or forecast for this week across a large part of the country: a cold stretch, winter storm, ice, heat, flooding, wildfire smoke, or a tropical system the National Hurricane Center is tracking. Say who it affects. Do not turn one town's forecast into everyone's weather.
- A named awareness week or special day in the next 14 days, such as a DEA drug take-back day or NHTSA Child Passenger Safety Week, only if an official calendar says it is this week or next.
- A current FBI, IC3, FTC, or CISA warning about a specific scam or cyber threat.
- A FEMA, Ready.gov, USFA, NFPA, CDC, or NHTSA notice that is timed to this week, not a generic evergreen tip.

Rules:
- Use National Weather Service, National Hurricane Center, DEA, NHTSA, FBI, IC3, FTC, CISA, FEMA, Ready.gov, USFA, NFPA, or CDC pages.
- Every item needs a source URL that opens the actual alert, outlook, or observance. No homepages and no invented links.
- Do not invent a hurricane, a cold snap, a scam, a take-back day, or an awareness week.
- Skip one city's crash, one department's incident, and anything that already ended.
- If you cannot verify anything for this week, return {"events":[]}.

Return JSON only:
{"events":[{"title":"","kind":"weather|warning|awareness|holiday","summary":"","whyThisWeek":"","sourceName":"","sourceUrl":"https://","audience":"police|fire|emergency_management|general"}]}
Include at most 5 events.`
}

export function parseCurrentEvents(data: unknown): NationalCurrentEvent[] {
  const events = data && typeof data === "object" && Array.isArray((data as { events?: unknown }).events)
    ? (data as { events: unknown[] }).events
    : []
  const parsed: NationalCurrentEvent[] = []
  for (const item of events) {
    if (!item || typeof item !== "object") continue
    const row = item as Record<string, unknown>
    const kind = text(row.kind) as NationalCurrentEvent["kind"]
    const audience = text(row.audience) as NationalCurrentEvent["audience"]
    const url = sourceUrl(row.sourceUrl)
    const title = text(row.title)
    const summary = text(row.summary)
    const whyThisWeek = text(row.whyThisWeek)
    if (!title || !summary || !whyThisWeek || !url || !KINDS.has(kind)) continue
    parsed.push({
      title,
      summary,
      whyThisWeek,
      kind,
      sourceName: text(row.sourceName) || "Official source",
      sourceUrl: url,
      audience: AUDIENCES.has(audience) ? audience : "general",
    })
    if (parsed.length >= 5) break
  }
  return parsed
}

export function formatCurrentEventsBrief(events: NationalCurrentEvent[]): string {
  if (events.length === 0) {
    return [
      "CURRENT EVENTS",
      "No verified national weather alert, official warning, or awareness week was found for this week.",
      "Do not invent a hurricane, a cold snap, an FBI warning, a drug take-back day, or an awareness week.",
    ].join("\n")
  }
  const lines = events.map(
    (event) =>
      `- ${event.title} (${event.kind}, ${event.audience}). ${event.summary} Why this week: ${event.whyThisWeek} Source: ${event.sourceName} ${event.sourceUrl}`
  )
  return [
    "CURRENT EVENTS",
    "These were verified for this week. At least one article must teach one of them, name it, and cite its source.",
    "Do not invent a different hurricane, warning, take-back day, or awareness week.",
    "Do not say the whole country is under a local forecast unless the source says that.",
    "The article may name the states in a source, such as Arizona and California. Graphics must say our area, not those place names.",
    ...lines,
  ].join("\n")
}
