/**
 * Calibrated text-fidelity policy: soft fail -> auto-revise once -> deliver with warning,
 * and never charge when the delivered graphic has confirmed materially wrong text.
 * Run: npx --yes tsx --test lib/graphic-studio/text-fidelity-policy.test.ts
 */

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { graphicTextReviewDecision } from "./graphic-billing"
import {
  inspectionIsShipable,
  inspectionIsTextOnlyIssue,
  inspectionNeedsCorrection,
  inspectionUnavailable,
} from "./inspection-types"
import { toInspection } from "./qa-normalize"
import type { GraphicQaResult } from "./schemas"

const APPROVED = {
  headline: "Lock It or Leave It",
  message: "• Lock your vehicle doors\n• Take your keys with you\n• Remove visible valuables",
}

function raw(over: Partial<GraphicQaResult> = {}): GraphicQaResult {
  return {
    pass: true,
    issues: [],
    accidental_logo: false,
    outcome: "passed",
    notes: [],
    extracted_headline: APPROVED.headline,
    extracted_message: "Lock your vehicle doors Take your keys with you Remove visible valuables",
    headline_text_status: "match",
    message_text_status: "match",
    creative_notes: [],
    defects: [],
    ...over,
  }
}

describe("false-block prevention: whitespace / bullet / line-break differences", () => {
  it("model cries 'mismatch' over bullets + line breaks but the read-back equals the copy -> ships", () => {
    const insp = toInspection(
      raw({
        pass: false,
        outcome: "correction_required",
        message_text_status: "mismatch",
        issues: ["Message bullets and line breaks differ from approved text"],
        defects: [
          {
            category: "text_fidelity",
            severity: "major",
            description: "Bullet points and line breaks differ from the approved message",
            confidence: "medium",
          },
        ],
      }),
      "qa-model",
      APPROVED
    )
    assert.equal(inspectionIsShipable(insp), true)
    assert.equal(insp.textFidelity?.worst, "none")
    assert.equal(insp.textFidelity?.materiallyWrong, false)
    assert.equal(insp.defects.length, 0)
    assert.equal(graphicTextReviewDecision(insp).warning, null)
  })

  it("model says 'uncertain' but the read-back is exact -> ships (no wasted regenerations)", () => {
    const insp = toInspection(
      raw({
        pass: false,
        outcome: "human_review_required",
        headline_text_status: "uncertain",
        message_text_status: "uncertain",
      }),
      "qa-model",
      APPROVED
    )
    assert.equal(inspectionIsShipable(insp), true)
    assert.equal(inspectionNeedsCorrection(insp), false)
  })

  it("read-back that folds the headline into the message block still matches", () => {
    const insp = toInspection(
      raw({
        extracted_message:
          "Lock It or Leave It\nLock your vehicle doors\nTake your keys with you\nRemove visible valuables",
      }),
      "qa-model",
      APPROVED
    )
    assert.equal(inspectionIsShipable(insp), true)
    assert.equal(insp.textFidelity?.message.status, "match")
  })

  it("model's contradicted 'critical wording' claim against an exact read-back is demoted, not blocking", () => {
    const insp = toInspection(
      raw({
        pass: false,
        outcome: "critical_failure",
        defects: [
          {
            category: "text_fidelity",
            severity: "critical",
            description: "Message wording appears different from the approved message",
            confidence: "medium",
            evidence: "Looks different",
          },
        ],
      }),
      "qa-model",
      APPROVED
    )
    assert.equal(inspectionIsShipable(insp), true)
    assert.ok(insp.notes.some((n) => /did not confirm/.test(n)))
  })

  it("clipped-text complaints are NOT demoted even when the read-back looks exact", () => {
    const insp = toInspection(
      raw({
        pass: false,
        outcome: "correction_required",
        defects: [
          {
            category: "text_fidelity",
            severity: "major",
            description: "Last line of the message is clipped at the bottom edge",
            confidence: "high",
          },
        ],
      }),
      "qa-model",
      APPROVED
    )
    assert.equal(inspectionIsShipable(insp), false)
  })

  it("one dropped filler word is a note, not a block", () => {
    const minor = toInspection(
      raw({
        extracted_message: "Thieves target vehicles with valuables, so remove them and lock the doors",
      }),
      "qa-model",
      {
        headline: APPROVED.headline,
        message: "Thieves target vehicles with visible valuables, so remove them and lock the doors",
      }
    )
    assert.equal(inspectionIsShipable(minor), true)
    assert.equal(minor.outcome, "passed_with_notes")
    assert.equal(minor.textFidelity?.message.status, "minor_diff")
  })
})

describe("real text defects are caught even when the QA model says 'match'", () => {
  it("swapped headline words: critical, text-only, auto-revisable, materially wrong -> NOT billable", () => {
    const insp = toInspection(
      raw({ extracted_headline: "Lock It and Lose It", headline_text_status: "match" }),
      "qa-model",
      APPROVED
    )
    assert.equal(inspectionIsShipable(insp), false)
    assert.equal(inspectionNeedsCorrection(insp), true)
    assert.equal(inspectionIsTextOnlyIssue(insp), true)
    assert.equal(insp.textFidelity?.materiallyWrong, true)
    assert.ok(insp.defects.some((d) => d.category === "text_fidelity" && d.severity === "critical"))

    const decision = graphicTextReviewDecision(insp)
    assert.equal(decision.billable, false)
    assert.equal(decision.reason, "materially_wrong_text")
    assert.match(decision.warning || "", /not charged/i)
    assert.match(decision.warning || "", /Lock It or Leave It/)
  })

  it("dropped 'never' in the message is material and not billable", () => {
    const insp = toInspection(
      raw({
        extracted_message: "Leave your keys inside the vehicle overnight.",
      }),
      "qa-model",
      { headline: APPROVED.headline, message: "Never leave your keys inside the vehicle overnight." }
    )
    assert.equal(insp.textFidelity?.materiallyWrong, true)
    assert.equal(graphicTextReviewDecision(insp).billable, false)
  })

  it("misspelled headline: soft fail -> auto-revise eligible -> if it persists it is delivered AND billable with a warning", () => {
    const insp = toInspection(
      raw({
        extracted_headline: "Lock It or Leav It",
        headline_text_status: "mismatch",
        pass: false,
        outcome: "correction_required",
      }),
      "qa-model",
      APPROVED
    )
    assert.equal(inspectionIsShipable(insp), false)
    assert.equal(inspectionNeedsCorrection(insp), true) // triggers messaging auto-revise before logo paste
    assert.equal(inspectionIsTextOnlyIssue(insp), true) // if it persists: deliver for edit without logo paste
    assert.equal(insp.textFidelity?.worst, "spelling")
    assert.equal(insp.textFidelity?.materiallyWrong, false)

    const decision = graphicTextReviewDecision(insp)
    assert.equal(decision.billable, true)
    assert.equal(decision.reason, "possible_text_issue")
    assert.match(decision.warning || "", /Review required/)
  })

  it("model-confirmed several-word problem is materially wrong (moderate + confirmed) -> not billable", () => {
    const insp = toInspection(
      raw({
        extracted_message: "Lock your vehicle doors Bring your phone inside Remove visible valuables",
        message_text_status: "mismatch",
        pass: false,
        outcome: "correction_required",
      }),
      "qa-model",
      APPROVED
    )
    assert.equal(insp.textFidelity?.message.confirmed, true)
    assert.equal(insp.textFidelity?.materiallyWrong, true)
    assert.equal(graphicTextReviewDecision(insp).billable, false)
  })

  it("moderate diff the model called a match is unconfirmed -> delivered with warning but still billable", () => {
    const insp = toInspection(
      raw({
        extracted_message: "Lock your vehicle doors Take your keys with you Remove all valuables",
        message_text_status: "match",
      }),
      "qa-model",
      {
        headline: APPROVED.headline,
        message: "Lock your vehicle doors, take your keys with you, remove visible valuables",
      }
    )
    // "visible" -> "all valuables": 'all' is a meaning word, so this is material, not moderate
    assert.equal(insp.textFidelity?.worst, "material")

    const soft = toInspection(
      raw({
        extracted_message: "Lock your vehicle windows, take your keys with you, remove visible valuables",
        message_text_status: "match",
      }),
      "qa-model",
      {
        headline: APPROVED.headline,
        message: "Lock your vehicle doors, take your keys with you, remove visible valuables",
      }
    )
    assert.equal(soft.textFidelity?.worst, "moderate")
    assert.equal(soft.textFidelity?.message.confirmed, false)
    assert.equal(soft.textFidelity?.materiallyWrong, false)
    assert.equal(graphicTextReviewDecision(soft).billable, true)
    assert.equal(inspectionIsTextOnlyIssue(soft), true)
  })

  it("nothing readable and the model agrees: confirmed missing text is not billable", () => {
    const insp = toInspection(
      raw({
        extracted_message: "",
        message_text_status: "missing",
        pass: false,
        outcome: "correction_required",
      }),
      "qa-model",
      APPROVED
    )
    assert.equal(insp.textFidelity?.materiallyWrong, true)
    assert.equal(graphicTextReviewDecision(insp).billable, false)
  })
})

describe("unverified read-back is delivered with a warning, not blanked or regenerated", () => {
  it("no extraction + model uncertain -> human review, text-only, billable", () => {
    const insp = toInspection(
      raw({
        extracted_message: "",
        message_text_status: "uncertain",
        pass: false,
        outcome: "human_review_required",
      }),
      "qa-model",
      APPROVED
    )
    assert.equal(insp.outcome, "human_review_required")
    assert.equal(inspectionNeedsCorrection(insp), false) // revising cannot fix an unreadable read-back
    assert.equal(inspectionIsTextOnlyIssue(insp), true)
    const decision = graphicTextReviewDecision(insp)
    assert.equal(decision.billable, true)
    assert.equal(decision.reason, "unverified")
    assert.match(decision.warning || "", /could not automatically confirm/i)
  })
})

describe("text-only delivery never masks non-text safety / branding failures", () => {
  it("accidental logo is never text-only", () => {
    const insp = toInspection(
      raw({
        extracted_headline: "Lock It or Leav It",
        headline_text_status: "mismatch",
        accidental_logo: true,
        pass: false,
        outcome: "critical_failure",
      }),
      "qa-model",
      APPROVED
    )
    assert.equal(inspectionIsTextOnlyIssue(insp), false)
  })

  it("an unsafe-depiction defect alongside a text issue is not text-only", () => {
    const insp = toInspection(
      raw({
        extracted_headline: "Lock It or Leav It",
        headline_text_status: "mismatch",
        pass: false,
        outcome: "critical_failure",
        defects: [
          {
            category: "safety_accuracy",
            severity: "critical",
            description: "Graphic shows keys left in the ignition as recommended behaviour",
            confidence: "high",
            evidence: "Keys visible in ignition with a thumbs-up",
          },
        ],
      }),
      "qa-model",
      APPROVED
    )
    assert.equal(inspectionIsTextOnlyIssue(insp), false)
    assert.equal(inspectionIsShipable(insp), false)
  })

  it("QA unavailable is never text-only", () => {
    const insp = toInspection(raw({ outcome: "inspection_unavailable", pass: false }), "qa-model", APPROVED)
    assert.equal(inspectionIsTextOnlyIssue(insp), false)
    assert.equal(inspectionUnavailable(insp) || insp.outcome !== "passed", true)
  })

  it("no approved copy supplied -> legacy behaviour (no fidelity block)", () => {
    const insp = toInspection(raw(), "qa-model")
    assert.equal(insp.textFidelity, undefined)
    assert.equal(inspectionIsShipable(insp), true)
  })
})

describe("billing policy for delivered-for-review graphics", () => {
  it("clean inspection: billable, no warning", () => {
    const insp = toInspection(raw(), "qa-model", APPROVED)
    const d = graphicTextReviewDecision(insp)
    assert.deepEqual(d, { billable: true, warning: null, reason: "verified" })
  })

  it("no fidelity info: billable, no warning", () => {
    assert.deepEqual(graphicTextReviewDecision({}), { billable: true, warning: null, reason: "verified" })
  })
})
