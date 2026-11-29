import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  findUnauthorizedClaims,
  groundingFactsFromPayload,
  groundingFactsFromTipLine,
  neutralizeUnauthorizedClaims,
  resolveTipLineAnonymity,
} from "./pio-claim-grounding"
import {
  buildCall1Facts,
  normalizePressReleasePayload,
  type PressReleasePayload,
} from "./pio-normalized-facts"

const basePayload = (): PressReleasePayload => ({
  agencyName: "Riverside Police Department",
  city: "Riverside",
  state: "CA",
  incidentType: "investigation",
  incidentSummary:
    "Police are investigating an incident downtown involving a juvenile. Identifying details about the juvenile are not being released. A description of any suspects has not been confirmed.",
  investigationOngoing: true,
  persons: [],
  arrests: [],
  entryType: "none",
  contactName: "PIO",
  contactPhone: "909-555-0100",
  contactEmail: "pio@example.gov",
  tipLine: "909-555-0199",
  protectedVictim: true,
})

describe("pio claim grounding", () => {
  it("flags anonymity when tip line is not anonymous", () => {
    const facts = groundingFactsFromTipLine({ tipLine: "909-555-0199" })
    const v = findUnauthorizedClaims(
      "Anyone with information can provide tips anonymously at 909-555-0199.",
      facts
    )
    assert.ok(v.some((x) => x.claimType === "anonymous_reporting"))
  })

  it("allows anonymity when explicitly authorized", () => {
    const facts = groundingFactsFromTipLine({
      tipLine: "909-555-0199",
      tipLineIsAnonymous: true,
    })
    const v = findUnauthorizedClaims(
      "Tips may be submitted anonymously at 909-555-0199.",
      facts
    )
    assert.equal(v.filter((x) => x.claimType === "anonymous_reporting").length, 0)
  })

  it("flags confidential, safety guarantee, and unauthorized public action", () => {
    const facts = groundingFactsFromTipLine({ tipLine: "909-555-0199" })
    const text =
      "Tips are confidential. You are safe. Please report any suspicious activity."
    const v = findUnauthorizedClaims(text, facts)
    assert.ok(v.some((x) => x.claimType === "confidential_reporting"))
    assert.ok(v.some((x) => x.claimType === "guarantee_of_safety"))
    assert.ok(v.some((x) => x.claimType === "unauthorized_public_action"))
  })

  it("does not map plain tipLine into anonymous_tip_line fact", () => {
    const facts = buildCall1Facts(basePayload())
    assert.equal(facts.tip_line, "909-555-0199")
    assert.equal(facts.anonymous_tip_line, null)
    assert.equal(facts.tip_line_is_anonymous, false)
  })

  it("tolerates missing persons/arrests arrays without throwing", () => {
    const incomplete = {
      ...basePayload(),
      persons: undefined,
      arrests: undefined,
    } as unknown as PressReleasePayload
    const facts = buildCall1Facts(incomplete)
    assert.deepEqual(facts.arrests, [])
    assert.deepEqual(facts.suspects, [])
    assert.deepEqual(facts.victims, [])
  })

  it("sets anonymous_tip_line only when authorized", () => {
    const facts = buildCall1Facts({
      ...basePayload(),
      tipLineIsAnonymous: true,
    })
    assert.equal(facts.anonymous_tip_line, "909-555-0199")
    assert.equal(facts.tip_line_is_anonymous, true)
  })

  it("regression: phase4 professional + editorial samples would fail grounding", () => {
    const facts = groundingFactsFromTipLine({ tipLine: "909-555-0199" })
    const professional =
      "Anyone with information is encouraged to contact the department or provide tips anonymously at 909-555-0199."
    const editorial =
      "Residents are encouraged to report any suspicious activity and can contact the department or use the anonymous tip line at 909-555-0199."
    assert.ok(findUnauthorizedClaims(professional, facts).length >= 1)
    assert.ok(findUnauthorizedClaims(editorial, facts).length >= 2)
  })

  it("three-state tip anonymity: unspecified forbids anonymous and not-anonymous claims", () => {
    assert.equal(resolveTipLineAnonymity({ tipLine: "555-0100" }), "unspecified")
    assert.equal(
      resolveTipLineAnonymity({ tipLine: "555-0100", tipLineIsAnonymous: true }),
      "anonymous"
    )
    assert.equal(
      resolveTipLineAnonymity({ tipLine: "555-0100", tipLineIsAnonymous: false }),
      "non_anonymous"
    )

    const unspecified = groundingFactsFromTipLine({ tipLine: "555-0100" })
    assert.ok(
      findUnauthorizedClaims("Tips may be submitted anonymously at 555-0100.", unspecified).some(
        (v) => v.claimType === "anonymous_reporting"
      )
    )
    assert.ok(
      findUnauthorizedClaims("Please note that this tip line is not anonymous.", unspecified).some(
        (v) => v.claimType === "non_anonymous_reporting"
      )
    )

    const explicitNon = groundingFactsFromTipLine({
      tipLine: "555-0100",
      tipLineIsAnonymous: false,
    })
    assert.equal(
      findUnauthorizedClaims("Please note that this tip line is not anonymous.", explicitNon).length,
      0
    )
  })

  it("does not flag ordinary suspect description language as confirmed identity", () => {
    const facts = groundingFactsFromTipLine({ tipLine: "909-555-0199" })
    const v = findUnauthorizedClaims(
      "The suspect was last seen wearing a dark hoodie near Main Street.",
      facts
    )
    assert.equal(v.filter((x) => x.claimType === "confirmed_suspect").length, 0)
  })

  it("flags confirmed-suspect identification claims without supporting facts", () => {
    const facts = groundingFactsFromTipLine({ tipLine: "909-555-0199" })
    const v = findUnauthorizedClaims(
      "The suspect was identified as John Doe.",
      facts
    )
    assert.ok(v.some((x) => x.claimType === "confirmed_suspect"))
  })

  it("derives confirmed-suspect authorization from named arrests", () => {
    const facts = groundingFactsFromPayload({
      tipLine: "909-555-0199",
      arrests: [{ name: "Jane Roe", details: "Arrested for burglary" }],
      persons: [],
      investigationOngoing: false,
      resolutionText: "The investigation concluded with an arrest.",
    })
    assert.equal(facts.hasConfirmedSuspect, true)
    assert.equal(facts.allowsInvestigationOutcome, true)
    assert.equal(facts.allowsPublicActionAsk, true)
  })

  it("neutralizes unauthorized anonymity language instead of requiring a blank draft", () => {
    const facts = groundingFactsFromTipLine({ tipLine: "909-555-0199" })
    const cleaned = neutralizeUnauthorizedClaims(
      "Anyone with information can provide tips anonymously at 909-555-0199.",
      facts
    )
    assert.ok(cleaned.neutralized.includes("anonymous_reporting"))
    assert.equal(findUnauthorizedClaims(cleaned.text, facts).length, 0)
    assert.match(cleaned.text, /909-555-0199/)
    assert.doesNotMatch(cleaned.text, /anonymously/i)
  })

  it("normalizePressReleasePayload preserves unspecified tip anonymity", () => {
    const unspecified = normalizePressReleasePayload({
      agencyName: "Test PD",
      city: "Springfield",
      state: "IL",
      incidentType: "Burglary",
      investigationOngoing: true,
      tipLine: "555-0100",
      persons: [],
      arrests: [],
      contactName: "PIO",
      contactPhone: "555-0199",
      contactEmail: "pio@example.gov",
    })
    assert.equal(unspecified.tipLineIsAnonymous, undefined)
    assert.equal(buildCall1Facts(unspecified).tip_line_anonymity, "unspecified")

    const nonAnon = normalizePressReleasePayload({
      ...unspecified,
      tipLineIsAnonymous: false,
    })
    assert.equal(nonAnon.tipLineIsAnonymous, false)
    assert.equal(buildCall1Facts(nonAnon).tip_line_anonymity, "non_anonymous")
  })
})
