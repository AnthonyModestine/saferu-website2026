import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  formatIsoDateDisplay,
  guardInventedIncidentDate,
  humanizeIsoDates,
  localIsoDate,
  neutralizeReleaseDateAsIncidentDate,
  parseDateDisplayToIso,
  resolveReleaseDate,
  resolveReleaseTimeZone,
  textMentionsReleaseDate,
} from "./press-release-dates"

// 9:30 p.m. Eastern on Saturday Nov 28, 2026 == 02:30 UTC on Nov 29.
const EVENING_ET = new Date("2026-11-29T02:30:00Z")

describe("release date time zone (D-3)", () => {
  it("does not shift an evening US-Eastern date to the next UTC day", () => {
    assert.equal(EVENING_ET.toISOString().slice(0, 10), "2026-11-29") // the old buggy value
    const r = resolveReleaseDate({ state: "NY" }, EVENING_ET)
    assert.equal(r.iso, "2026-11-28")
    assert.equal(r.display, "November 28, 2026")
    assert.equal(r.source, "local_today")
  })

  it("defaults to America/New_York when no zone or state is available", () => {
    const r = resolveReleaseDate({}, EVENING_ET)
    assert.equal(r.timeZone, "America/New_York")
    assert.equal(r.timeZoneSource, "default")
    assert.equal(r.iso, "2026-11-28")
  })

  it("uses the state's zone (Pacific: still Nov 28 at 6:30 p.m.)", () => {
    const r = resolveReleaseDate({ state: "ca" }, EVENING_ET)
    assert.equal(r.timeZone, "America/Los_Angeles")
    assert.equal(r.timeZoneSource, "state")
    assert.equal(r.iso, "2026-11-28")
  })

  it("prefers an explicit valid agency zone over the state", () => {
    const tz = resolveReleaseTimeZone({ timeZone: "America/Chicago", state: "CA" })
    assert.deepEqual(tz, { timeZone: "America/Chicago", source: "agency" })
    assert.equal(resolveReleaseTimeZone({ agency: { timeZone: "America/Denver" } }).timeZone, "America/Denver")
  })

  it("ignores invalid zones", () => {
    assert.equal(resolveReleaseTimeZone({ timeZone: "Mars/Olympus", state: "TX" }).timeZone, "America/Chicago")
  })

  it("can roll backwards for zones behind UTC early in the UTC day", () => {
    assert.equal(localIsoDate(new Date("2026-11-28T08:00:00Z"), "Pacific/Honolulu"), "2026-11-27")
  })

  it("uses a supplied release date verbatim (no UTC midnight shift)", () => {
    const r = resolveReleaseDate({ releaseDate: "2026-11-28", state: "NY" }, new Date("2026-12-25T12:00:00Z"))
    assert.equal(r.iso, "2026-11-28")
    assert.equal(r.display, "November 28, 2026")
    assert.equal(r.source, "supplied")
  })

  it("falls back to local today for invalid supplied dates", () => {
    assert.equal(resolveReleaseDate({ releaseDate: "2026-02-31", state: "NY" }, EVENING_ET).iso, "2026-11-28")
    assert.equal(resolveReleaseDate({ releaseDate: "11/28/2026", state: "NY" }, EVENING_ET).iso, "2026-11-28")
  })

  it("formats ISO dates without depending on the host time zone", () => {
    assert.equal(formatIsoDateDisplay("2026-01-01"), "January 1, 2026")
    assert.equal(formatIsoDateDisplay("2026-12-31"), "December 31, 2026")
    assert.equal(formatIsoDateDisplay("not-a-date"), "")
  })

  it("parses display dates back to ISO", () => {
    assert.equal(parseDateDisplayToIso("November 29, 2026"), "2026-11-29")
    assert.equal(parseDateDisplayToIso("Nov. 29, 2026"), "2026-11-29")
    assert.equal(parseDateDisplayToIso("2026-11-29"), "2026-11-29")
    assert.equal(parseDateDisplayToIso("sometime"), null)
  })
})

describe("neutralizeReleaseDateAsIncidentDate (D-1)", () => {
  const RELEASE = "2026-11-29"

  it("rewrites a leading 'On <release date>,' clause to neutral timing", () => {
    const r = neutralizeReleaseDateAsIncidentDate(
      "On November 29, 2026, police responded to a report of shots fired on Oak Avenue.",
      RELEASE
    )
    assert.equal(r.changed, true)
    assert.equal(r.text, "Police responded to a report of shots fired on Oak Avenue.")
  })

  it("keeps a following time clause", () => {
    const r = neutralizeReleaseDateAsIncidentDate(
      "On Sunday, November 29, 2026 at 9:40 p.m., officers responded to Oak Avenue.",
      RELEASE
    )
    assert.equal(r.text, "At 9:40 p.m., officers responded to Oak Avenue.")
  })

  it("handles mid-sentence and sentence-start occurrences", () => {
    const r = neutralizeReleaseDateAsIncidentDate(
      "A man was hurt. On Nov. 29, officers arrived. Detectives responded on November 29, 2026 to the scene.",
      RELEASE
    )
    assert.equal(r.text, "A man was hurt. Officers arrived. Detectives responded to the scene.")
  })

  it("handles ISO and numeric forms", () => {
    assert.equal(neutralizeReleaseDateAsIncidentDate("On 2026-11-29, police responded.", RELEASE).text, "Police responded.")
    assert.equal(neutralizeReleaseDateAsIncidentDate("Officers responded on 11/29/2026.", RELEASE).text, "Officers responded.")
  })

  it("leaves other dates and unrelated text untouched", () => {
    const text = "On November 30, 2026, a hearing is scheduled. Police responded to Oak Avenue."
    const r = neutralizeReleaseDateAsIncidentDate(text, RELEASE)
    assert.equal(r.changed, false)
    assert.equal(r.text, text)
  })

  it("preserves paragraph breaks and reports no change when nothing was rewritten", () => {
    // Real regression: the whitespace tidy flattened "\n\n" and falsely reported changed=true,
    // turning community requests / Facebook posts into one block and adding a bogus review note.
    const text = "Request for Information\n\nOfficers are investigating overnight.\n\nFor emergencies, call 911.\n\nTip line: 555-0100"
    const r = neutralizeReleaseDateAsIncidentDate(text, RELEASE)
    assert.equal(r.changed, false)
    assert.equal(r.text, text)
  })

  it("keeps paragraph breaks intact when it does rewrite a date", () => {
    const text = "Police responded on November 29, 2026.\n\nAnyone with video should call 555-0100."
    const r = neutralizeReleaseDateAsIncidentDate(text, RELEASE)
    assert.equal(r.changed, true)
    assert.match(r.text, /\n\nAnyone with video/)
    assert.doesNotMatch(r.text, /November 29/)
  })

  it("does not match longer day numbers (29 vs 290/2)", () => {
    const text = "On November 290, 2026 nothing happened."
    assert.equal(neutralizeReleaseDateAsIncidentDate(text, RELEASE).changed, false)
  })

  it("detects release-date mentions in agency text", () => {
    assert.equal(textMentionsReleaseDate("shooting on Nov 29 near oak", RELEASE), true)
    assert.equal(textMentionsReleaseDate("shooting oak ave. investigation ongoing", RELEASE), false)
  })
})

describe("guardInventedIncidentDate (D-1)", () => {
  const base = {
    bodyParagraphs: [
      "On November 29, 2026, Riverside police responded to a shooting on Oak Avenue.",
      "An adult male was taken to a hospital with non-life-threatening injuries.",
    ],
    facebook: "On November 29, 2026, officers responded to Oak Avenue. Details are limited.",
    x: "Police responded to Oak Ave. Investigation ongoing.",
    talkingPoints: ["The incident occurred on November 29, 2026."],
    assistanceRequest: "",
  }

  it("rewrites invented incident dates and adds a plain-language note", () => {
    const r = guardInventedIncidentDate(base, {
      releaseIso: "2026-11-29",
      incidentDate: "",
      agencySuppliedText: JSON.stringify({ incidentSummary: "shooting oak ave. adult male to hospital." }),
    })
    assert.equal(r.rewritten, true)
    assert.equal(r.stillSuspect, false)
    assert.equal(r.package.bodyParagraphs[0], "Riverside police responded to a shooting on Oak Avenue.")
    assert.equal(r.package.bodyParagraphs[1], base.bodyParagraphs[1])
    assert.equal(r.package.facebook, "Officers responded to Oak Avenue. Details are limited.")
    assert.equal(r.package.talkingPoints[0], "The incident occurred.")
    assert.equal(r.notes.length, 1)
    assert.match(r.notes[0], /No incident date was supplied/)
  })

  it("is a no-op when an incident date was supplied", () => {
    const r = guardInventedIncidentDate(base, { releaseIso: "2026-11-29", incidentDate: "2026-11-29" })
    assert.equal(r.rewritten, false)
    assert.deepEqual(r.package, base)
    assert.deepEqual(r.notes, [])
  })

  it("is a no-op when the agency's own notes mention that date", () => {
    const r = guardInventedIncidentDate(base, {
      releaseIso: "2026-11-29",
      agencySuppliedText: JSON.stringify({ incidentSummary: "shooting Nov 29 on oak ave" }),
    })
    assert.equal(r.rewritten, false)
    assert.deepEqual(r.package, base)
  })

  it("never blanks a field", () => {
    const r = guardInventedIncidentDate(
      { ...base, bodyParagraphs: ["On November 29, 2026."], talkingPoints: [] },
      { releaseIso: "2026-11-29" }
    )
    assert.equal(r.package.bodyParagraphs[0], "On November 29, 2026.")
  })
})

describe("humanizeIsoDates (ISO dateline leftovers)", () => {
  it("renders standalone ISO dates in the long form", () => {
    assert.deepEqual(humanizeIsoDates("Released 2026-11-28 by Riverside PD."), {
      text: "Released November 28, 2026 by Riverside PD.",
      changed: true,
    })
    assert.equal(humanizeIsoDates("(2026-11-28)").text, "(November 28, 2026)")
    assert.equal(humanizeIsoDates("On 2026-01-05.").text, "On January 5, 2026.")
  })

  it("handles several dates and trailing punctuation", () => {
    assert.equal(
      humanizeIsoDates("From 2026-11-28, through 2026-12-01!").text,
      "From November 28, 2026, through December 1, 2026!"
    )
  })

  it("leaves case numbers, URLs and invalid dates alone", () => {
    for (const keep of [
      "Case 2026-11-28-001 is open.",
      "See https://example.gov/news/2026-11-28/update",
      "Ref 2026-13-45 is not a date.",
      "Report A2026-11-28.",
    ]) {
      assert.deepEqual(humanizeIsoDates(keep), { text: keep, changed: false })
    }
  })

  it("is a no-op for empty text and already-long dates", () => {
    assert.deepEqual(humanizeIsoDates(""), { text: "", changed: false })
    assert.deepEqual(humanizeIsoDates("On November 28, 2026."), { text: "On November 28, 2026.", changed: false })
  })
})
