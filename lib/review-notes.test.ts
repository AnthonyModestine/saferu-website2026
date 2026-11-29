import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { isInaccurateNote, isUnintelligibleNote, sanitizeReviewNotes } from "./review-notes"
import { resolveInvestigationOngoing } from "./pio-copy-guards"

const PUBLIC = "Riverside police are seeking a vehicle seen on Oak Avenue. Anyone with video should call the tip line."

describe("review notes: unintelligible", () => {
  it("drops notes that leak internal vocabulary", () => {
    for (const bad of [
      "Call 2 omitted fact IDs for the Facebook post.",
      "usedFactIds did not include F3.",
      "Schema validation adjusted the finalPackage.",
      "Quality gate normalized the JSON output.",
      "[F4] unsupported",
      "{ \"status\": \"approved\" }",
    ]) {
      assert.equal(isUnintelligibleNote(bad), true, bad)
    }
  })

  it("keeps plain-English notes (including vehicle model names)", () => {
    for (const ok of [
      "Confirm the vehicle description with the reporting officer.",
      "Confirm the Ford F150 plate before publishing.",
      "Verify the tip line number.",
    ]) {
      assert.equal(isUnintelligibleNote(ok), false, ok)
    }
  })

  it("drops fragments too short to act on", () => {
    assert.equal(isUnintelligibleNote("ok"), true)
    assert.equal(isUnintelligibleNote("   "), true)
  })
})

describe("review notes: inaccurate", () => {
  it("rejects a 'removed' claim when the quoted text is still in the copy", () => {
    assert.equal(isInaccurateNote('Removed "tip line" from the post.', PUBLIC), true)
  })

  it("accepts a 'removed' claim that matches the copy", () => {
    assert.equal(isInaccurateNote('Removed "anonymous" from the tip line wording.', PUBLIC), false)
  })

  it("rejects an 'added' claim when the quoted text is absent, accepts when present", () => {
    assert.equal(isInaccurateNote('Added "case number 24-1001" to the release.', PUBLIC), true)
    assert.equal(isInaccurateNote('Added "Oak Avenue" to the location.', PUBLIC), false)
  })

  it("does not judge notes without quoted text", () => {
    assert.equal(isInaccurateNote("Removed an unsupported claim.", PUBLIC), false)
  })

  it("treats apostrophes as prose, not quotes", () => {
    assert.equal(isInaccurateNote("Added the department's phone wording; it doesn't change facts.", PUBLIC), false)
  })
})

describe("sanitizeReviewNotes", () => {
  it("keeps good notes in order, removes duplicates, jargon and contradicted claims", () => {
    const notes = sanitizeReviewNotes(
      [
        "Confirm the vehicle description.",
        "confirm the vehicle description",
        "Call 1 omitted fact IDs.",
        'Removed "Oak Avenue" from the location.',
        "",
        null,
        undefined,
        "Verify the tip line number.",
      ],
      PUBLIC
    )
    assert.deepEqual(notes, ["Confirm the vehicle description.", "Verify the tip line number."])
  })

  it("drops over-long notes", () => {
    assert.deepEqual(sanitizeReviewNotes(["x ".repeat(300)], PUBLIC), [])
  })
})

describe("investigationOngoing defaults (harness code paths)", () => {
  it("an explicit value always wins", () => {
    assert.equal(resolveInvestigationOngoing(false, "Burglary"), false)
    assert.equal(resolveInvestigationOngoing(true, "crime_prevention"), true)
  })

  it("defaults to ongoing only for incident types that are investigated", () => {
    assert.equal(resolveInvestigationOngoing(undefined, "Burglary"), true)
    assert.equal(resolveInvestigationOngoing(undefined, "shooting"), true)
    assert.equal(resolveInvestigationOngoing(undefined, "missing_person"), true)
    assert.equal(resolveInvestigationOngoing(undefined, "Crime Prevention"), false)
    assert.equal(resolveInvestigationOngoing(undefined, "weather advisory"), false)
    assert.equal(resolveInvestigationOngoing(undefined, "public notice"), false)
  })

  it("non-boolean junk falls back to the type-based default", () => {
    assert.equal(resolveInvestigationOngoing("yes", "Burglary"), true)
    assert.equal(resolveInvestigationOngoing(null, "safety tip"), false)
  })
})
