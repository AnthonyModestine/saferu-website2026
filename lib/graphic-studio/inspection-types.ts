/**
 * Structured Graphic Studio quality inspection outcomes.
 * Critical safety/accuracy failures must never be treated as passes.
 */

export const INSPECTION_OUTCOMES = [
  "passed",
  "passed_with_notes",
  "correction_required",
  "critical_failure",
  "human_review_required",
  "inspection_unavailable",
] as const

export type InspectionOutcome = (typeof INSPECTION_OUTCOMES)[number]

export const DEFECT_SEVERITIES = ["critical", "major", "minor", "note"] as const
export type DefectSeverity = (typeof DEFECT_SEVERITIES)[number]

export const DEFECT_CATEGORIES = [
  "text_fidelity",
  "safety_accuracy",
  "agency_branding",
  "message_clarity",
  "readability",
  "composition",
  "typography",
  "visual_defect",
  "instruction_adherence",
  "other",
] as const

export type DefectCategory = (typeof DEFECT_CATEGORIES)[number]

export type InspectionDefect = {
  category: DefectCategory
  severity: DefectSeverity
  description: string
  location?: string
  observation?: string
  suggestedCorrection?: string
  confidence?: "high" | "medium" | "low"
  /** Set when produced by the deterministic approved-text diff rather than the QA model. */
  source?: "programmatic_text_diff"
}

/** Per-field verdict after reconciling the QA model's read-back with a programmatic diff. */
export type TextFieldVerdict = {
  field: "headline" | "message"
  /** Programmatic severity (formatting-insensitive). */
  severity: "none" | "minor" | "spelling" | "moderate" | "material"
  /** Final status after reconciliation. */
  status: "match" | "minor_diff" | "mismatch" | "uncertain" | "not_checked"
  /** True when a defect worse than a note was confirmed (model and diff agree, or diff is material). */
  confirmed: boolean
  expected: string
  read: string
}

export type InspectionTextFidelity = {
  headline: TextFieldVerdict
  message: TextFieldVerdict
  /** Worst programmatic severity across the two fields. */
  worst: TextFieldVerdict["severity"]
  /** At least one field could not be read confidently. */
  unverified: boolean
  /** Materially wrong text is confirmed — the customer must not be charged. */
  materiallyWrong: boolean
}

export type GraphicInspection = {
  /** Present when approved copy was supplied and compared programmatically. */
  textFidelity?: InspectionTextFidelity
  outcome: InspectionOutcome
  /** Backward-compatible boolean: true only for passed / passed_with_notes */
  pass: boolean
  accidentalLogo: boolean
  defects: InspectionDefect[]
  issues: string[]
  notes: string[]
  model: string
  inspectedAt: string
}

export function inspectionIsShipable(inspection: GraphicInspection): boolean {
  return inspection.outcome === "passed" || inspection.outcome === "passed_with_notes"
}

export function inspectionNeedsCorrection(inspection: GraphicInspection): boolean {
  return (
    inspection.outcome === "correction_required" ||
    inspection.outcome === "critical_failure"
  )
}

/**
 * Non-shipable ONLY because of approved-text fidelity (spelling / wording / unverified read-back).
 * Customer Graphic Studio revises these before logo paste; if they still fail within the
 * correction budget, deliver for edit without pasting the logo (and withhold charge when
 * wording is confirmed materially wrong). Never true for logo problems, unsafe depictions,
 * wrong agency, or QA unavailable.
 */
export function inspectionIsTextOnlyIssue(inspection: GraphicInspection): boolean {
  if (inspectionIsShipable(inspection)) return false
  if (inspection.outcome === "inspection_unavailable") return false
  if (inspection.accidentalLogo) return false
  const tf = inspection.textFidelity
  if (!tf) return false
  if (tf.worst === "none" && !tf.unverified) return false
  return inspection.defects.every(
    (d) =>
      d.category === "text_fidelity" ||
      ((d.severity === "note" || d.severity === "minor") &&
        d.category !== "safety_accuracy" &&
        d.category !== "agency_branding")
  )
}

export function inspectionUnavailable(inspection: GraphicInspection): boolean {
  return inspection.outcome === "inspection_unavailable"
}

/** Confirmed unsafe-practice recommendation — deliver for edit, but do not charge. */
export function inspectionHasHardSafetyBlock(inspection: GraphicInspection): boolean {
  return inspection.defects.some(
    (d) => d.category === "safety_accuracy" && d.severity === "critical"
  )
}

/**
 * Customer Graphic Studio: after corrections are exhausted, decide whether to still
 * hand the customer a usable graphic (with a review warning) instead of blanking it.
 * Hard safety blocks are delivered but not billable. Soft QA / unavailable → deliver + bill.
 */
export function customerGraphicReviewFallback(
  inspection: GraphicInspection
): {
  billable: boolean
  warning: string
  textFidelityReason: "unverified" | "possible_text_issue" | "materially_wrong_text"
} {
  if (inspectionUnavailable(inspection)) {
    return {
      billable: true,
      textFidelityReason: "unverified",
      warning:
        "Review required — SaferU could not finish the automatic quality check on this graphic. Read every word and check the picture carefully before posting.",
    }
  }

  if (inspectionHasHardSafetyBlock(inspection)) {
    const detail =
      inspection.defects
        .filter((d) => d.category === "safety_accuracy" && d.severity === "critical")
        .map((d) => d.description)
        .join(" ") || "Possible unsafe depiction"
    const clipped = detail.length > 200 ? `${detail.slice(0, 197)}…` : detail
    return {
      billable: false,
      textFidelityReason: "materially_wrong_text",
      warning:
        `Review required — do not post this graphic as is. SaferU flagged a possible safety problem (${clipped}). ` +
        `You were not charged. Use an edit to fix it, or generate again.`,
    }
  }

  const issues = (inspection.issues || []).filter(Boolean).join("; ")
  const clipped =
    issues.length > 200 ? `${issues.slice(0, 197)}…` : issues || "quality review notes"
  return {
    billable: true,
    textFidelityReason: "possible_text_issue",
    warning:
      `Review required — automatic quality review flagged this graphic (${clipped}). ` +
      `Check it carefully before posting, or use an edit to fix it.`,
  }
}

export function makeUnavailableInspection(model: string, detail?: string): GraphicInspection {
  return {
    outcome: "inspection_unavailable",
    pass: false,
    accidentalLogo: false,
    defects: [
      {
        category: "other",
        severity: "major",
        description: detail || "Quality inspector unavailable",
        confidence: "low",
      },
    ],
    issues: [detail || "Quality inspector unavailable"],
    notes: [],
    model,
    inspectedAt: new Date().toISOString(),
  }
}

export function makeCriticalInspection(
  model: string,
  defects: InspectionDefect[]
): GraphicInspection {
  const issues = defects.map((d) => d.description)
  return {
    outcome: "critical_failure",
    pass: false,
    accidentalLogo: defects.some((d) => d.category === "agency_branding"),
    defects,
    issues,
    notes: [],
    model,
    inspectedAt: new Date().toISOString(),
  }
}
