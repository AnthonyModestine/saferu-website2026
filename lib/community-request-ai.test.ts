import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  ensureTipLineInRenderedRequest,
  renderAssistanceRequest,
} from "./community-request-ai"
import {
  buildCall3UserPayloadFromPressRelease,
  normalizePressReleasePayload,
} from "./pio-normalized-facts"

/** Staging validation case that previously omitted the tip line. */
const stagingCommunityCase = {
  agencyName: "SaferU Validation Police Department",
  incidentType: "Burglary",
  location: "400 block of Oak Street",
  timeframe: "evening of November 23, 2026",
  whatToLookFor: "people or vehicles near unlocked rear doors",
  tipLine: "555-0100",
  tipLineIsAnonymous: false,
}

describe("community request tip-line preservation", () => {
  it("staging case Call 3 payload includes tip line and submission methods", () => {
    const payload = normalizePressReleasePayload({
      ...stagingCommunityCase,
      footageTimeframe: stagingCommunityCase.timeframe,
      requestFootage: true,
      investigationOngoing: true,
      persons: [],
      arrests: [],
      entryType: "none",
      contactName: "",
      contactPhone: "",
      contactEmail: "",
    })
    const call3 = buildCall3UserPayloadFromPressRelease(payload)
    assert.equal(call3.tip_line, "555-0100")
    assert.equal(call3.tip_line_anonymity, "non_anonymous")
    assert.equal(call3.timeframe_needed, "evening of November 23, 2026")
    assert.equal(call3.what_to_look_for, "people or vehicles near unlocked rear doors")
    assert.ok(
      (call3.submission_methods as string[]).some((m) => m.includes("555-0100")),
      "submission methods must include tip line"
    )
    assert.ok(
      !(call3.submission_methods as string[]).some((m) => /anonymous tip line/i.test(m)),
      "must not label tip as anonymous when explicitly non-anonymous"
    )
  })

  it("deterministically restores omitted tip line without inventing anonymity", () => {
    const rendered = renderAssistanceRequest({
      status: "ready",
      headline: "Request for Information on Burglary Incident",
      paragraphs: [
        "The SaferU Validation Police Department is seeking assistance regarding a burglary in the 400 block of Oak Street on the evening of November 23, 2026.",
        "We are asking anyone with doorbell, security, or business video covering people or vehicles near unlocked rear doors in that area during that time to come forward.",
      ],
      safetyLine: "For emergencies, please call 911.",
      usedFactIds: ["f1"],
      detailsToVerify: [],
      humanReviewReason: "",
    })
    assert.doesNotMatch(rendered, /555-0100/)
    const fixed = ensureTipLineInRenderedRequest(
      rendered,
      stagingCommunityCase.tipLine,
      stagingCommunityCase.tipLineIsAnonymous
    )
    assert.match(fixed, /Tip line: 555-0100/)
    assert.doesNotMatch(fixed, /anonymous/i)
    assert.match(fixed, /911/)
  })

  it("does not duplicate tip line when already present", () => {
    const text = "Please call the tip line at 555-0100 with information."
    assert.equal(ensureTipLineInRenderedRequest(text, "555-0100", false), text)
  })
})
