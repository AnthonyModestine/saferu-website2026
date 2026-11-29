import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { deterministicChecks } from "./multi-output-ai"
import { normalizePressReleasePayload } from "./pio-normalized-facts"

const PR_ONLY = { pressRelease: true, facebook: false, twitter: false, talkingPoints: false, videoRequest: false }
// 9:30 p.m. Eastern Nov 28, 2026 == Nov 29 UTC.
const EVENING_ET = new Date("2026-11-29T02:30:00Z")

function payload(extra: Record<string, unknown> = {}) {
  return normalizePressReleasePayload({
    agencyName: "Riverside Police Department",
    city: "Riverside",
    state: "NY",
    incidentType: "shooting",
    incidentSummary: "shooting oak ave. one adult male to hospital non life threatening. investigation ongoing.",
    investigationOngoing: true,
    contactName: "PIO",
    contactPhone: "909-555-0100",
    contactEmail: "pio@riverside.example.gov",
    ...extra,
  })
}

function pkg(overrides: Record<string, unknown> = {}) {
  return {
    dateline: { city: "Riverside", state: "NY", releaseDate: "November 28, 2026" },
    bodyParagraphs: [
      "On November 28, 2026, Riverside police responded to a report of a shooting on Oak Avenue.",
      "An adult male was taken to a hospital with non-life-threatening injuries.",
    ],
    mediaContact: { name: "PIO", agency: "Riverside PD", phone: "909-555-0100", secondaryPhone: "", email: "pio@riverside.example.gov" },
    facebook: "",
    x: "",
    talkingPoints: [] as string[],
    assistanceRequest: "",
    ...overrides,
  }
}

describe("deterministicChecks: release date vs incident date", () => {
  it("neutralizes an invented incident date equal to the (local) release date", () => {
    const out = deterministicChecks(payload(), pkg(), PR_ONLY, { now: EVENING_ET })
    assert.equal(out.hardBlock.length, 0)
    assert.equal(
      out.package.bodyParagraphs[0],
      "Riverside police responded to a report of a shooting on Oak Avenue."
    )
    assert.ok(out.softIssues.some((s) => /No incident date was supplied/.test(s)))
    assert.equal(out.package.dateline.releaseDate, "November 28, 2026")
  })

  it("neutralizes the date the model derived from the UTC day when releaseDate is unsupplied", () => {
    // Model wrote Nov 29 (UTC "tomorrow") in the dateline and body; local release date is Nov 28.
    const out = deterministicChecks(
      payload(),
      pkg({
        dateline: { city: "Riverside", state: "NY", releaseDate: "November 29, 2026" },
        bodyParagraphs: ["On November 29, 2026, officers responded to Oak Avenue."],
      }),
      PR_ONLY,
      { now: EVENING_ET }
    )
    assert.equal(out.package.dateline.releaseDate, "November 28, 2026")
    // Nov 29 no longer equals the release date, so it is left for review rather than silently rewritten.
    assert.match(out.package.bodyParagraphs[0], /November 29, 2026/)
  })

  it("leaves dates alone when an incident date was supplied", () => {
    const out = deterministicChecks(payload({ incidentDate: "2026-11-28" }), pkg(), PR_ONLY, { now: EVENING_ET })
    assert.match(out.package.bodyParagraphs[0], /^On November 28, 2026, Riverside police/)
    assert.ok(!out.softIssues.some((s) => /No incident date was supplied/.test(s)))
  })

  it("renders leftover ISO dates in every public output as long-form dates", () => {
    const out = deterministicChecks(
      payload({ incidentDate: "2026-11-27" }),
      pkg({
        dateline: { city: "Riverside", state: "NY", releaseDate: "2026-11-28" },
        bodyParagraphs: ["On 2026-11-27, Riverside police responded to Oak Avenue. Case 2026-11-27-004 is open."],
        facebook: "Update from 2026-11-27 on Oak Avenue.",
        x: "Oak Avenue update, 2026-11-27.",
        talkingPoints: ["Incident date: 2026-11-27."],
      }),
      { ...PR_ONLY, facebook: true, twitter: true, talkingPoints: true },
      { now: EVENING_ET }
    )
    const all = [
      out.package.bodyParagraphs.join(" "),
      out.package.facebook,
      out.package.x,
      out.package.talkingPoints.join(" "),
    ].join(" ")
    assert.doesNotMatch(all.replace("2026-11-27-004", ""), /\d{4}-\d{2}-\d{2}/)
    assert.match(out.package.bodyParagraphs[0], /On November 27, 2026, Riverside police/)
    assert.match(out.package.bodyParagraphs[0], /Case 2026-11-27-004 is open/)
    assert.equal(out.package.x, "Oak Avenue update, November 27, 2026.")
    assert.equal(out.package.dateline.releaseDate, "November 28, 2026")
  })

  it("fills an empty dateline date with the resolved release date", () => {
    const out = deterministicChecks(
      payload(),
      pkg({ dateline: { city: "Riverside", state: "NY", releaseDate: "" } }),
      PR_ONLY,
      { now: EVENING_ET }
    )
    assert.equal(out.package.dateline.releaseDate, "November 28, 2026")
    assert.ok(!out.softIssues.some((s) => /dateline is incomplete/.test(s)))
  })

  it("keeps hard safety rails (protected-person name still hard-blocks)", () => {
    const out = deterministicChecks(
      payload({ persons: [{ name: "Jamie Doe", isMinor: true, description: "" }] }),
      pkg({ bodyParagraphs: ["On November 28, 2026, police said Jamie Doe was hurt."] }),
      PR_ONLY,
      { now: EVENING_ET }
    )
    assert.ok(out.hardBlock.some((m) => /juvenile or protected-person name/.test(m)))
  })
})
