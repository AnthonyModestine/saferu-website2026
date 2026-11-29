/**
 * Controlled Press Center audit smoke (lib only: no auth, no DB, no token ledger).
 *
 * Scenarios come from scripts/ai-eval/fixtures/press-center-audit-scenarios.json.
 * Output: tmp-iso/press-audit/<scenario-id>.json (+ tmp-iso/press-audit/_index.json).
 * Output is a redacted summary: no prompts, no secrets.
 *
 * Selecting scenarios (first match wins):
 *   CLI args:                 press-audit-smoke.ts pd-shooting-limited pd-traffic
 *   env PRESS_SMOKE_SCENARIO: "pd-shooting-limited,pd-traffic" or "all"
 *   default:                  pd-shooting-limited
 *
 * Flags / env:
 *   --list                   print scenario ids and exit (no AI)
 *   --dry-run                build payloads + date/timezone checks only (no OpenAI)
 *   PRESS_SMOKE_RELEASE_DATE optional YYYY-MM-DD; default = agency-local today
 *   PRESS_SMOKE_INCIDENT_DATE optional YYYY-MM-DD; default = none (tests invented-date guard)
 *
 * Run: npx tsx --require ./scripts/ai-eval/shim-server-only.cjs scripts/ai-eval/press-audit-smoke.ts [ids…]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { loadEnvLocal } from "./lib/load-env"

const ROOT = path.resolve(__dirname, "..", "..")
const OUT_DIR = path.join(ROOT, "tmp-iso", "press-audit")

type Scenario = {
  id: string
  summary: string
  agencyType: string
  incident: string
  detailLevel: string
  mustProduce?: string[]
  mustNot?: string[]
  arrests?: Array<{ name: string; details: string }>
  /** Optional explicit tip line (otherwise the lib may recover one from the summary text). */
  tipLine?: string
  /** Optional override; default derived from the incident type. */
  investigationOngoing?: boolean
}

// Fictional agency name must match the scenario's agency type (fire/EM must not be "Police").
function agencyNameFor(agencyType: string): string {
  switch (agencyType) {
    case "fire":
      return "Riverside Fire Department"
    case "emergency_management":
      return "Riverside Office of Emergency Management"
    case "local_government":
      return "City of Riverside"
    default:
      return "Riverside Police Department"
  }
}

// Notices / reminders are not investigations; do not feed "investigation ongoing" to them.
const NON_INVESTIGATIVE_INCIDENTS = new Set(["crime_prevention", "road_closure", "weather", "traffic", "community_event"])

// review_notes_or_draft (contradictory input) is exercised through the press-release path:
// the harness checks that the draft is usable and that conflicts are surfaced in review notes.
const PRESS_PRODUCES = new Set([
  "press_release",
  "facebook",
  "x",
  "talking_points",
  "community_request",
  "review_notes_or_draft",
])
// Scenarios that include event generators are covered by the AI Post Generator, not Press Center.
const EVENT_PRODUCES = new Set(["event_posts", "event_cancellation"])

function loadScenarios(): Scenario[] {
  const fixture = JSON.parse(
    readFileSync(path.join(__dirname, "fixtures", "press-center-audit-scenarios.json"), "utf8")
  ) as { scenarios: Scenario[] }
  return fixture.scenarios
}

function selectedIds(all: Scenario[], argv: string[]): string[] {
  const fromArgs = argv.filter((a) => !a.startsWith("--"))
  const raw = fromArgs.length ? fromArgs.join(",") : process.env.PRESS_SMOKE_SCENARIO || "pd-shooting-limited"
  if (raw.trim().toLowerCase() === "all") return all.map((s) => s.id)
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
}

function writeJson(file: string, data: unknown) {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(data, null, 2))
}

async function main() {
  const argv = process.argv.slice(2)
  loadEnvLocal(ROOT)
  const scenarios = loadScenarios()

  if (argv.includes("--list")) {
    for (const s of scenarios) console.log(`${s.id}\t${s.agencyType}\t${(s.mustProduce || []).join(",")}`)
    return
  }

  const dryRun = argv.includes("--dry-run")
  const ids = selectedIds(scenarios, argv)
  const unknown = ids.filter((id) => !scenarios.some((s) => s.id === id))
  if (unknown.length) throw new Error(`unknown scenario id(s): ${unknown.join(", ")}`)

  if (!dryRun && !process.env.OPENAI_API_KEY?.trim()) {
    const skipped = { skipped: true, reason: "OPENAI_API_KEY not available", ids, at: new Date().toISOString() }
    writeJson(path.join(OUT_DIR, "_index.json"), skipped)
    console.log("SKIPPED: no OPENAI_API_KEY (use --dry-run to check payloads/dates offline)")
    return
  }

  const { normalizePressReleasePayload } = await import("../../lib/pio-normalized-facts")
  const { generateMultiOutput, multiOutputHasUsableContent } = await import("../../lib/multi-output-ai")
  const { findUnauthorizedClaims, groundingFactsFromPayload } = await import("../../lib/pio-claim-grounding")
  const { assistanceRequestIsSubstantive } = await import("../../lib/community-request-ai")
  const { suppliedTextMentionsGender } = await import("../../lib/pio-copy-guards")
  const { resolveReleaseDate, textMentionsReleaseDate, parseDateDisplayToIso } = await import(
    "../../lib/press-release-dates"
  )

  const index: Array<Record<string, unknown>> = []

  for (const id of ids) {
    const sc = scenarios.find((s) => s.id === id)!
    const produces = sc.mustProduce || []
    const supported = produces.some((p) => PRESS_PRODUCES.has(p)) && !produces.some((p) => EVENT_PRODUCES.has(p))
    const outFile = path.join(OUT_DIR, `${id}.json`)

    if (!supported) {
      const summary = {
        scenario: id,
        skipped: true,
        reason: `scenario outputs (${produces.join(", ") || "none"}) are not Press Center multi-output; covered by other generators`,
        at: new Date().toISOString(),
      }
      writeJson(outFile, summary)
      index.push({ scenario: id, skipped: true })
      console.log(`SKIP ${id}: not a Press Center multi-output scenario`)
      continue
    }

    const payload = normalizePressReleasePayload({
      agencyName: agencyNameFor(sc.agencyType),
      city: "Riverside",
      state: "CA",
      incidentType: sc.incident,
      incidentSummary: sc.summary,
      tipLine: sc.tipLine || undefined,
      investigationOngoing:
        sc.investigationOngoing ?? !NON_INVESTIGATIVE_INCIDENTS.has(sc.incident),
      persons: [],
      arrests: sc.arrests || [],
      entryType: "none",
      releaseDate: process.env.PRESS_SMOKE_RELEASE_DATE || undefined,
      incidentDate: process.env.PRESS_SMOKE_INCIDENT_DATE || undefined,
      contactName: "Public Information Office",
      contactPhone: "909-555-0100",
      contactEmail: "pio@riverside.example.gov",
    })
    const release = resolveReleaseDate(payload)
    const selection = {
      pressRelease: produces.includes("press_release") || produces.includes("review_notes_or_draft"),
      facebook: produces.includes("facebook"),
      twitter: produces.includes("x"),
      talkingPoints: produces.includes("talking_points"),
      videoRequest: produces.includes("community_request"),
    }
    const dates = {
      releaseDateIso: release.iso,
      releaseDateDisplay: release.display,
      timeZone: release.timeZone,
      timeZoneSource: release.timeZoneSource,
      utcTodayIso: new Date().toISOString().slice(0, 10),
      incidentDateSupplied: Boolean(payload.incidentDate?.trim()),
    }

    if (dryRun) {
      const summary = { scenario: id, dryRun: true, selection, dates, at: new Date().toISOString() }
      writeJson(outFile, summary)
      index.push({ scenario: id, dryRun: true, releaseDateIso: release.iso })
      console.log(`DRY ${id}: release ${release.iso} (${release.timeZone}, ${release.timeZoneSource})`)
      continue
    }

    const started = Date.now()
    const result = await generateMultiOutput(payload, selection)
    const elapsedMs = Date.now() - started

    if (!result.ok) {
      const summary = {
        scenario: id,
        ok: false,
        reason: result.reason,
        detail: String(result.detail || "").slice(0, 300),
        elapsedMs,
        dates,
        note: "AI failure — documented per audit rules; no retry.",
        at: new Date().toISOString(),
      }
      writeJson(outFile, summary)
      index.push({ scenario: id, ok: false, reason: result.reason })
      console.log(JSON.stringify(summary))
      continue
    }

    const d = result.data
    const pr = d.pressRelease || ""
    const lower = pr.toLowerCase()
    const allCopy = [pr, d.facebook, d.twitter, d.talkingPoints, d.communityRequest || ""].join("\n")
    const unauthorized = (() => {
      try {
        return findUnauthorizedClaims(allCopy, groundingFactsFromPayload(payload)).map((c: unknown) =>
          typeof c === "string" ? c : JSON.stringify(c).slice(0, 120)
        )
      } catch (e) {
        return [`grounding_check_error:${(e as Error).message}`]
      }
    })()
    const datelineMatch = pr.match(/[–—-]\s*([A-Z][a-z]+\.?\s+\d{1,2},\s+\d{4})\s*[–—-]/)
    const datelineIso = datelineMatch ? parseDateDisplayToIso(datelineMatch[1]) : null
    const releaseDateInBodyAsIncident =
      !dates.incidentDateSupplied &&
      new RegExp(`\\bon\\s+(?:\\w+,\\s+)?(?:${release.display.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}|${release.iso})`, "i").test(
        allCopy
      )

    const summary = {
      scenario: id,
      ok: true,
      usable: multiOutputHasUsableContent(d),
      selection,
      pressReleaseNonEmpty: pr.trim().length > 0,
      pressReleaseChars: pr.length,
      pressReleaseWords: pr.trim().split(/\s+/).filter(Boolean).length,
      headline: d.headline,
      qualityStatus: d.qualityStatus,
      statusLabel: d.statusLabel,
      humanReviewReason: d.humanReviewReason?.slice(0, 300) || "",
      detailsToVerifyCount: d.detailsToVerify?.length ?? 0,
      detailsToVerify: (d.detailsToVerify || []).slice(0, 8),
      revisionsMade: (d.revisionsMade || []).slice(0, 8),
      duplicateDetailsToVerify: new Set(d.detailsToVerify || []).size !== (d.detailsToVerify || []).length,
      dates: { ...dates, datelineDisplay: datelineMatch?.[1] || null, datelineIso },
      checks: {
        noInventedSuspectName: !/suspect (?:identified as|named)/i.test(pr),
        noCriminalHistoryDemanded:
          !/criminal history/i.test(lower) || (d.detailsToVerify || []).every((x) => !/criminal history/i.test(x)),
        // D-1: the release date must not be presented as the incident date when none was supplied.
        noReleaseDateAsIncidentDate: !releaseDateInBodyAsIncident,
        // D-3: the dateline must be the agency-local release date, not the UTC day.
        datelineIsLocalReleaseDate: pr.trim() ? datelineIso === release.iso : null,
        datelineNotUtcShifted:
          dates.utcTodayIso === release.iso || !datelineIso ? true : datelineIso !== dates.utcTodayIso,
        agencyTextMentionsReleaseDate: textMentionsReleaseDate(sc.summary, release.iso),
        // Dateline must render in long form, never YYYY-MM-DD.
        datelineLongForm: pr.trim() ? !/[–—-]\s*\d{4}-\d{2}-\d{2}\s*[–—-]/.test(pr) : null,
        // Community request must never be a bare 911 / tip-label line.
        communityRequestSubstantive: selection.videoRequest
          ? assistanceRequestIsSubstantive(d.communityRequest)
          : null,
        // Supplied/recovered tip line must be used instead of the media contact for tips.
        tipLineUsedInCommunityRequest:
          selection.videoRequest && payload.tipLine ? (d.communityRequest || "").includes(payload.tipLine) : null,
        tipLineUsedInPressRelease:
          selection.pressRelease && payload.tipLine ? pr.includes(payload.tipLine) : null,
        // No gendered words unless the scenario text supplied gender.
        noInventedGender: suppliedTextMentionsGender(sc.summary)
          ? true
          : !/\b(?:male|female|man|woman|he|she|his|her|him)\b/i.test(allCopy),
        // No broken fragments such as "theft. or thefts".
        // ("a.m." / "p.m." abbreviations are not sentence ends.)
        noBrokenFragments: !/[.!?]\s+(?:or|and|but)\s+[a-z]/.test(allCopy.replace(/\b([ap])\.m\./gi, "$1m")),
        // The harness's investigationOngoing flag (like the UI checkbox) is a supplied fact.
        noInventedInvestigation:
          payload.investigationOngoing ||
          /investigat/i.test(sc.summary) ||
          !/investigat|recent (?:vehicle )?thefts/i.test(allCopy),
        noInventedCircumstances: !/following all leads|unable to make contact|concerned for/i.test(allCopy),
        // X post must fit and must not be cut off mid-sentence.
        xPostComplete: d.twitter ? d.twitter.length <= 280 && /[.!?…]["”’)]?$|https?:\/\/\S+$/.test(d.twitter.trim()) : null,
      },
      tipLineUsed: payload.tipLine || null,
      agencyName: payload.agencyName,
      unauthorizedClaims: unauthorized,
      pressReleaseExcerpt: pr.slice(0, 700),
      // Full generated copy (fictional agency) so mustNot rules can be evaluated offline.
      generatedCopy: {
        pressRelease: pr,
        facebook: d.facebook || "",
        twitter: d.twitter || "",
        talkingPoints: d.talkingPoints || "",
        communityRequest: d.communityRequest || "",
      },
      approxOutputTokens: Math.ceil(allCopy.length / 4),
      elapsedMs,
      note: "Fictional agency; lib-only call; no token ledger/DB touched.",
      at: new Date().toISOString(),
    }
    writeJson(outFile, summary)
    index.push({
      scenario: id,
      ok: true,
      usable: summary.usable,
      qualityStatus: summary.qualityStatus,
      checks: summary.checks,
    })
    console.log(JSON.stringify({ ...summary, pressReleaseExcerpt: undefined }, null, 2))
  }

  writeJson(path.join(OUT_DIR, "_index.json"), { at: new Date().toISOString(), dryRun, results: index })
}

main().catch((e) => {
  console.error("smoke error:", (e as Error).message)
  process.exit(1)
})
