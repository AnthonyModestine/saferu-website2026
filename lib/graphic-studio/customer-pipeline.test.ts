/**
 * Customer Graphic Studio pipeline invariants: messaging QA before logo paste.
 * Run: npx --yes tsx --test lib/graphic-studio/customer-pipeline.test.ts
 */

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { MAX_CORRECTION_ATTEMPTS, TEXT_FIDELITY_MAX_AUTO_REVISIONS } from "./constants"
import {
  customerGraphicReviewFallback,
  inspectionHasHardSafetyBlock,
  inspectionIsShipable,
  inspectionIsTextOnlyIssue,
  makeCriticalInspection,
  makeUnavailableInspection,
} from "./inspection-types"

describe("customer Graphic Studio messaging → logo order", () => {
  it("gives messaging defects the full correction budget before any soft delivery", () => {
    assert.equal(TEXT_FIDELITY_MAX_AUTO_REVISIONS, MAX_CORRECTION_ATTEMPTS)
    assert.ok(TEXT_FIDELITY_MAX_AUTO_REVISIONS >= 2)
  })

  it("keeps hard safety as deliver-for-edit without charge", () => {
    const unsafe = makeCriticalInspection("qa", [
      {
        category: "safety_accuracy",
        severity: "critical",
        description: "Shows water on a grease fire as recommended",
      },
    ])
    assert.equal(inspectionHasHardSafetyBlock(unsafe), true)
    assert.equal(inspectionIsShipable(unsafe), false)
    const fallback = customerGraphicReviewFallback(unsafe)
    assert.equal(fallback.billable, false)
  })

  it("does not treat QA unavailable as a clean messaging pass", () => {
    const unavailable = makeUnavailableInspection("qa", "timeout")
    assert.equal(inspectionIsShipable(unavailable), false)
    assert.equal(inspectionIsTextOnlyIssue(unavailable), false)
  })
})
