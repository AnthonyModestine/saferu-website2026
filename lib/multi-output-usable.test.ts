import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { multiOutputHasUsableContent, type MultiOutputResult } from "./multi-output-ai"

function emptyResult(overrides: Partial<MultiOutputResult> = {}): MultiOutputResult {
  return {
    pressRelease: "",
    facebook: "",
    twitter: "",
    talkingPoints: "",
    communityRequest: null,
    headline: "",
    body: [],
    mediaContact: { name: "", agency: "", phone: "", secondaryPhone: "", email: "" },
    detailsToVerify: ["note"],
    humanReviewReason: "Needs confirmation",
    qualityStatus: "needs_human_review",
    statusLabel: "Needs confirmation",
    revisionsMade: [],
    ...overrides,
  }
}

describe("multiOutputHasUsableContent", () => {
  it("is false when all customer-facing fields are empty (hard withhold)", () => {
    assert.equal(multiOutputHasUsableContent(emptyResult()), false)
  })

  it("is true when a press release draft is present with review notes", () => {
    assert.equal(
      multiOutputHasUsableContent(
        emptyResult({
          pressRelease: "RIVERSIDE, Calif. — Police are investigating a shooting…",
          statusLabel: "Draft ready — review notes",
          qualityStatus: "approved_with_revisions",
        })
      ),
      true
    )
  })

  it("treats a bare 911 line as unusable but a real community request as usable", () => {
    assert.equal(
      multiOutputHasUsableContent(
        emptyResult({ communityRequest: "For emergencies, please call 911.\n\nTip line: 555-0100" })
      ),
      false
    )
    assert.equal(
      multiOutputHasUsableContent(
        emptyResult({
          communityRequest:
            "Request for Information\n\nThe department asks neighbors with doorbell video to check footage from overnight.\n\nTip line: 555-0100",
        })
      ),
      true
    )
  })

  it("is true when only social or talking points are present", () => {
    assert.equal(multiOutputHasUsableContent(emptyResult({ facebook: "Update for residents." })), true)
    assert.equal(multiOutputHasUsableContent(emptyResult({ talkingPoints: "• Fact one" })), true)
  })
})
