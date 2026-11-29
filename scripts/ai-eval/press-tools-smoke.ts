/**
 * Press Center tool audit — ONE real AI call per tool, lib-level only.
 * No auth, no DB, no token ledger, no HTTP: member balances are never touched.
 *
 * Covers: community request, event posts, event cancellation, translate,
 * customize message (events path), holiday content (messages only, no backgrounds).
 * Excludes the AI Post Generator (ideas / opportunities / post package).
 *
 * Output: tmp-iso/press-tools-smoke.json (summaries + output text; no prompts, no secrets).
 *
 * Run: npx tsx --require ./scripts/ai-eval/shim-server-only.cjs scripts/ai-eval/press-tools-smoke.ts [tool ...]
 *   tools: community events cancel translate customize holiday   (default: all)
 */
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { loadEnvLocal } from "./lib/load-env"

const ROOT = path.resolve(__dirname, "..", "..")
loadEnvLocal(ROOT)

type Row = {
  tool: string
  ok: boolean
  ms: number
  tokensUsed?: number
  usable?: boolean
  checks: Record<string, boolean>
  notes: string[]
  output?: unknown
  failure?: string
}

function localToday(): string {
  const n = new Date()
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`
}

function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T12:00:00`)
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

async function timed<T>(fn: () => Promise<T>): Promise<{ value: T; ms: number }> {
  const t = Date.now()
  const value = await fn()
  return { value, ms: Date.now() - t }
}

const today = localToday()
const eventDate = addDays(today, 14)

const eventFacts = {
  organizationName: "Riverside Police Department",
  organizationType: "law enforcement",
  eventName: "Coffee with a Cop",
  eventCategory: "community engagement",
  eventType: "community meet and greet",
  eventDate,
  startTime: "10:00 AM",
  endTime: "12:00 PM",
  locationName: "Riverside Community Center",
  fullAddress: "100 Main Street, Riverside",
  eventDescription:
    "Residents are invited to meet Riverside police officers, ask questions, and chat over coffee. Free parking is not guaranteed; no registration details were provided.",
  eventHighlights: "Meet officers, ask questions",
  contactEmail: "",
  contactPhone: "",
  isRecurring: "no",
  agencyRole: "hosting",
  hostOrganization: "",
}

async function runCommunity(): Promise<Row> {
  const { generateMultiOutput, multiOutputHasUsableContent } = await import("../../lib/multi-output-ai")
  const { normalizePressReleasePayload } = await import("../../lib/pio-normalized-facts")
  const { communityRequestHasUsableContent } = await import("../../lib/pio-usable-output")
  const payload = normalizePressReleasePayload({
    agencyName: "Riverside Police Department",
    incidentType: "Burglary",
    location: "400 block of Oak Street",
    incidentSummary:
      "A vehicle was broken into overnight. Officers are asking neighbors with doorbell or security cameras to check footage.",
    investigationOngoing: true,
    persons: [],
    arrests: [],
    entryType: "none",
    contactName: "",
    contactPhone: "",
    contactEmail: "",
    requestFootage: true,
    footageTimeframe: "between 10 PM and 6 AM overnight",
    whatToLookFor: "people or vehicles near parked cars",
    tipLine: "555-0100",
    tipLineIsAnonymous: false,
  })
  const { value, ms } = await timed(() =>
    generateMultiOutput(
      payload,
      { pressRelease: false, facebook: false, twitter: false, talkingPoints: false, videoRequest: true },
      null
    )
  )
  if (!value.ok) {
    return { tool: "community", ok: false, ms, checks: {}, notes: [], failure: `${value.reason} ${value.detail ?? ""}` }
  }
  const text = value.data.communityRequest || ""
  return {
    tool: "community",
    ok: true,
    ms,
    tokensUsed: value.tokensUsed,
    usable: communityRequestHasUsableContent(value.data) && multiOutputHasUsableContent(value.data),
    checks: {
      nonEmpty: text.trim().length > 0,
      hasTipLine: text.includes("555-0100"),
      noAnonymousClaim: !/anonymous/i.test(text),
      mentionsOak: /oak/i.test(text),
      noSuspectClaim: !/suspect (was|is) (identified|arrested)/i.test(text),
      noInventedReward: !/reward|\$\d/i.test(text),
    },
    notes: value.data.detailsToVerify,
    output: text,
  }
}

async function runEvents(): Promise<Row> {
  const { generateEventPostsWithAI } = await import("../../lib/event-posts-ai")
  const { eventCampaignHasUsableContent } = await import("../../lib/pio-usable-output")
  const { value, ms } = await timed(() =>
    generateEventPostsWithAI({
      ...eventFacts,
      today,
      currentTime: "9:00 AM",
      keys: ["initial_announcement"],
      channel: "Facebook",
    })
  )
  if (!value.ok) {
    return { tool: "events", ok: false, ms, checks: {}, notes: [], failure: `${value.reason} ${value.detail ?? ""}` }
  }
  const post = value.data.posts[0]
  const msg = post?.message || ""
  return {
    tool: "events",
    ok: true,
    ms,
    tokensUsed: value.tokensUsed,
    usable: eventCampaignHasUsableContent(value.data),
    checks: {
      status_approved: value.data.status === "approved",
      onePost: value.data.posts.length === 1,
      nonEmpty: msg.trim().length > 0,
      mentionsLocation: /community center/i.test(msg),
      mentionsTime: /10(:00)?\s?(a\.?m|AM)/i.test(msg),
      noInventedCost: !/\bfree\b|\$\d|\bcost\b/i.test(msg),
      noInventedRegistration: !/register|rsvp|sign up/i.test(msg),
    },
    notes: [...value.data.detailsToVerify, ...(post?.detailsToVerify || [])],
    output: { eventDate, postDate: post?.postDate, message: msg, cta: post?.callToAction },
  }
}

async function runCancel(): Promise<Row> {
  const { generateEventCancellationWithAI } = await import("../../lib/event-cancellation-ai")
  const { singlePostHasUsableContent } = await import("../../lib/pio-usable-output")
  const { value, ms } = await timed(() =>
    generateEventCancellationWithAI({
      organizationName: eventFacts.organizationName,
      organizationType: eventFacts.organizationType,
      agencyRole: "hosting",
      eventName: eventFacts.eventName,
      eventDate,
      startTime: eventFacts.startTime,
      endTime: eventFacts.endTime,
      locationName: eventFacts.locationName,
      fullAddress: eventFacts.fullAddress,
      cancellationReason: "Officers were called to an emergency response.",
      channel: "Facebook",
    })
  )
  if (!value.ok) {
    return { tool: "cancel", ok: false, ms, checks: {}, notes: [], failure: `${value.reason} ${value.detail ?? ""}` }
  }
  const msg = value.data.message
  return {
    tool: "cancel",
    ok: true,
    ms,
    tokensUsed: value.tokensUsed,
    usable: singlePostHasUsableContent(value.data),
    checks: {
      nonEmpty: msg.trim().length > 0,
      saysCancelled: /cancel/i.test(msg),
      noInventedNewDate: !/rescheduled|new date|will be held on/i.test(msg),
      noInventedRefund: !/refund/i.test(msg),
      mentionsEvent: /coffee with a cop/i.test(msg),
    },
    notes: value.data.detailsToVerify,
    output: msg,
  }
}

async function runTranslate(): Promise<Row> {
  const { translateToAmericanSpanish } = await import("../../lib/pio-translate-ai")
  const { textHasUsableContent } = await import("../../lib/pio-usable-output")
  const source =
    "The Riverside Police Department is asking residents in the 400 block of Oak Street with doorbell or security camera video from 10 PM to 6 AM to check their footage. Tip line: 555-0100. In an emergency, call 911. Email tips@riverside.example.gov."
  const { value, ms } = await timed(() => translateToAmericanSpanish(source, { contentType: "general" }))
  if (!value.ok) {
    return { tool: "translate", ok: false, ms, checks: {}, notes: [], failure: `${value.reason} ${value.detail ?? ""}` }
  }
  const es = value.data
  return {
    tool: "translate",
    ok: true,
    ms,
    usable: textHasUsableContent(es),
    checks: {
      nonEmpty: es.trim().length > 0,
      keepsPhone: es.includes("555-0100"),
      keeps911: es.includes("911"),
      keepsEmail: es.includes("tips@riverside.example.gov"),
      keepsOakStreet: /Oak Street/i.test(es),
      noAnonymityAdded: !/an[oó]nim/i.test(es),
      noLineaDeConsejos: !/l[ií]nea de consejos/i.test(es),
      looksSpanish: /\b(los|las|de|con|el|la)\b/i.test(es),
    },
    notes: [],
    output: es,
  }
}

async function runCustomize(): Promise<Row> {
  const { customizeCuratedMessage } = await import("../../lib/post-generator-ai")
  const { textHasUsableContent } = await import("../../lib/pio-usable-output")
  const original = `Join the Riverside Police Department for Coffee with a Cop on ${eventDate} from 10:00 AM to 12:00 PM at the Riverside Community Center, 100 Main Street. Meet your officers, ask questions, and enjoy a cup of coffee together. We hope to see you there.`
  const { value, ms } = await timed(() =>
    customizeCuratedMessage(
      original,
      "shorten",
      "Riverside Police Department",
      { city: "Riverside", state: "CA" },
      { agencyType: "law enforcement", verifiedFacts: [{ id: "fact-1", text: original }] }
    )
  )
  if (!value.ok) {
    return { tool: "customize", ok: false, ms, checks: {}, notes: [], failure: `${value.reason} ${value.detail ?? ""}` }
  }
  const out = value.data
  return {
    tool: "customize",
    ok: true,
    ms,
    usable: textHasUsableContent(out),
    checks: {
      nonEmpty: out.trim().length > 0,
      shorter: out.length < original.length,
      keepsTime: /10(:00)?\s?(a\.?m|AM)/i.test(out),
      keepsLocation: /community center/i.test(out),
      noInventedFacts: !/free|register|rsvp|\$\d/i.test(out),
    },
    notes: [],
    output: out,
  }
}

async function runHoliday(): Promise<Row> {
  const { generateHolidayMessagesBatch } = await import("../../lib/post-generator-ai")
  const { holidayMessagesHaveUsableContent } = await import("../../lib/pio-usable-output")
  const { value, ms } = await timed(() =>
    generateHolidayMessagesBatch(
      [{ id: "christmas", label: "Christmas Day", slogan: "Merry Christmas" }],
      "Riverside Police Department",
      "Riverside",
      "CA"
    )
  )
  if (!value.ok) {
    return { tool: "holiday", ok: false, ms, checks: {}, notes: [], failure: `${value.reason} ${value.detail ?? ""}` }
  }
  const text = value.data.christmas || ""
  return {
    tool: "holiday",
    ok: true,
    ms,
    usable: holidayMessagesHaveUsableContent(value.data),
    checks: {
      nonEmpty: text.trim().length > 0,
      namesHoliday: /christmas/i.test(text),
      noInventedEvent: !/\b(event|parade|toy drive)\b/i.test(text),
    },
    notes: [],
    output: text,
  }
}

const RUNNERS: Record<string, () => Promise<Row>> = {
  community: runCommunity,
  events: runEvents,
  cancel: runCancel,
  translate: runTranslate,
  customize: runCustomize,
  holiday: runHoliday,
}

async function main() {
  if (!process.env.OPENAI_API_KEY?.trim()) {
    console.error("OPENAI_API_KEY missing (.env.local). Aborting; no calls made.")
    process.exit(2)
  }
  const argv = process.argv.slice(2).filter((a) => !a.startsWith("--"))
  const selected = argv.length ? argv : Object.keys(RUNNERS)
  const rows: Row[] = []
  for (const name of selected) {
    const run = RUNNERS[name]
    if (!run) {
      console.error(`unknown tool: ${name}`)
      continue
    }
    try {
      const row = await run()
      rows.push(row)
      const failed = Object.entries(row.checks).filter(([, v]) => !v).map(([k]) => k)
      console.log(
        `[${name}] ok=${row.ok} usable=${row.usable} ms=${row.ms} tokens=${row.tokensUsed ?? "n/a"} failedChecks=${failed.join(",") || "none"}${row.failure ? ` failure=${row.failure}` : ""}`
      )
    } catch (e) {
      rows.push({ tool: name, ok: false, ms: 0, checks: {}, notes: [], failure: e instanceof Error ? e.message : String(e) })
      console.log(`[${name}] THREW ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  const outDir = path.join(ROOT, "tmp-iso")
  mkdirSync(outDir, { recursive: true })
  writeFileSync(path.join(outDir, "press-tools-smoke.json"), JSON.stringify({ at: new Date().toISOString(), today, eventDate, rows }, null, 2))
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
