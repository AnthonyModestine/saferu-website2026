import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  assistanceRequestIsSubstantive,
  ensureTipLineInRenderedRequest,
  reconcileAssistanceRequest,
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

describe("community request gate reconciliation (real-AI regression)", () => {
  const draft = renderAssistanceRequest({
    status: "ready",
    headline: "Request for Information: Burglary in the 400 Block of Oak Street",
    paragraphs: [
      "The Riverside Police Department is investigating a burglary overnight in the 400 block of Oak Street.",
      "Officers are asking residents with doorbell or security cameras to check footage between 10 PM and 6 AM.",
    ],
    safetyLine: "For emergencies, please call 911.",
    usedFactIds: ["f1"],
    detailsToVerify: [],
    humanReviewReason: "",
  })

  it("falls back to the Call 3 draft when the gate returns only the 911 safety line", () => {
    // Observed live: gate moved the request into bodyParagraphs and left only this line.
    const gate = "For emergencies, please call 911."
    assert.equal(reconcileAssistanceRequest(gate, draft), draft.trim())
  })

  it("falls back to the draft when the gate text is empty", () => {
    assert.equal(reconcileAssistanceRequest("", draft), draft.trim())
  })

  it("keeps a complete gate revision", () => {
    const gate = draft.replace("burglary overnight", "burglary reported overnight")
    assert.equal(reconcileAssistanceRequest(gate, draft), gate.trim())
  })

  it("keeps the gate text when there is no draft", () => {
    assert.equal(reconcileAssistanceRequest("Please call 555-0100.", ""), "Please call 555-0100.")
  })

  it("assistanceRequestIsSubstantive rejects bare safety/tip lines, accepts real requests", () => {
    assert.equal(assistanceRequestIsSubstantive("For emergencies, please call 911."), false)
    assert.equal(assistanceRequestIsSubstantive("For emergencies, please call 911.\n\nTip line: 555-0100"), false)
    assert.equal(assistanceRequestIsSubstantive("Anonymous tip line: 555-0100"), false)
    assert.equal(assistanceRequestIsSubstantive(""), false)
    assert.equal(assistanceRequestIsSubstantive(null), false)
    assert.equal(assistanceRequestIsSubstantive(draft), true)
  })
})
