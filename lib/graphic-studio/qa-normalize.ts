/**
 * Pure inspection normalization — no OpenAI / server-only.
 *
 * Philosophy: creative preferences must not block publication;
 * unresolved material safety/factual concerns must not silently pass.
 */

import type {
  GraphicInspection,
  InspectionDefect,
  InspectionOutcome,
  InspectionTextFidelity,
  TextFieldVerdict,
} from "@/lib/graphic-studio/inspection-types"
import type { GraphicQaResult } from "@/lib/graphic-studio/schemas"
import {
  compareExtractedText,
  diffApprovedText,
  fidelityTokens,
  TEXT_DIFF_RANK,
  textFidelityNeedsHumanReview,
  type TextDiffResult,
  type TextFidelityStatus,
} from "@/lib/graphic-studio/text-fidelity"

/** Pure design preference — never critical by itself. */
const DESIGN_PREFERENCE_RE =
  /\b(artistic|aesthetic|composition preference|color preference|style preference|layout preference|personal taste)\b/i

/** Material safety / factual language — never demote away from blocking review. */
const MATERIAL_SAFETY_RE =
  /\b(unsafe|safety|airbag|rear-?facing|hazard|injury|death|incorrect (practice|depiction|equipment)|misleading|wrong (agency|contact|logo)|fabricat|seal|badge|emergency contact)\b/i

const SUBJECTIVE_TONE_RE =
  /\b(urgency|panic|dramatic|emotional tone|feels? (too )?(intense|alarming))\b/i

function isMaterialSafetyOrFactual(d: InspectionDefect): boolean {
  if (
    d.category === "safety_accuracy" ||
    d.category === "agency_branding" ||
    d.category === "text_fidelity"
  ) {
    return true
  }
  return MATERIAL_SAFETY_RE.test(d.description)
}

function isPureDesignPreference(d: InspectionDefect): boolean {
  if (isMaterialSafetyOrFactual(d)) return false
  return (
    (d.category === "composition" ||
      d.category === "typography" ||
      d.category === "message_clarity" ||
      d.category === "other") &&
    (DESIGN_PREFERENCE_RE.test(d.description) ||
      (SUBJECTIVE_TONE_RE.test(d.description) && !MATERIAL_SAFETY_RE.test(d.description)))
  )
}

function isCaseOnlyTextNit(d: InspectionDefect): boolean {
  if (d.category !== "text_fidelity") return false
  if (
    /\b(missing|wrong meaning|different words|extra instruction|invent|unreadable|not present)\b/i.test(
      d.description
    )
  ) {
    return false
  }
  return /\b(capitali[sz]|punctuation|colon|comma|apostrophe)\b/i.test(d.description)
}

/**
 * Demote only harmless creative preferences and pure case/punctuation nits.
 * Never demote material safety/factual defects merely because wording is uncertain
 * ("may", "might", "could", "appears").
 */
export function demoteUnsupportedCriticals(
  defects: InspectionDefect[]
): InspectionDefect[] {
  return defects.map((d) => {
    if (d.severity !== "critical") return d
    if (isMaterialSafetyOrFactual(d)) return d
    if (isPureDesignPreference(d) || isCaseOnlyTextNit(d)) {
      return { ...d, severity: "major" as const }
    }
    return d
  })
}

/** Unresolved material concerns with low confidence → human review, not silent pass. */
export function needsHumanReviewForUnresolvedSafety(
  defects: InspectionDefect[]
): boolean {
  return defects.some((d) => {
    if (!isMaterialSafetyOrFactual(d)) return false
    if (d.severity === "critical") return false // already blocks as critical
    if (d.source === "programmatic_text_diff") return false // deterministic; handled by auto-revise
    const conf = d.confidence
    const uncertainLang = /\b(may|might|could|possibly|seem|appears?|unclear|uncertain)\b/i.test(
      d.description
    )
    return conf === "low" || conf === "medium" || uncertainLang
  })
}

function statusFromRaw(
  status: TextFidelityStatus | undefined,
  extracted: string | undefined
): TextFidelityStatus {
  if (status) return status
  if (!extracted?.trim()) return "missing"
  return "uncertain"
}

function deriveOutcome(raw: GraphicQaResult, defects: InspectionDefect[]): InspectionOutcome {
  if (raw.accidental_logo) return "critical_failure"
  if (defects.some((d) => d.severity === "critical")) return "critical_failure"
  if (raw.outcome === "inspection_unavailable") return "inspection_unavailable"
  if (raw.outcome === "human_review_required") return "human_review_required"

  if (needsHumanReviewForUnresolvedSafety(defects)) {
    return "human_review_required"
  }

  const statusFidelity = {
    headlineStatus: statusFromRaw(raw.headline_text_status, raw.extracted_headline),
    messageStatus: statusFromRaw(raw.message_text_status, raw.extracted_message),
    headlineNormalizedExpected: "",
    messageNormalizedExpected: "",
    headlineNormalizedExtracted: raw.extracted_headline
      ? raw.extracted_headline.toLowerCase()
      : null,
    messageNormalizedExtracted: raw.extracted_message
      ? raw.extracted_message.toLowerCase()
      : null,
  }

  // Uncertain text recognition ≠ pass and ≠ confirmed spelling failure.
  if (textFidelityNeedsHumanReview(statusFidelity as never)) {
    return "human_review_required"
  }

  if (
    raw.headline_text_status === "mismatch" ||
    raw.headline_text_status === "missing" ||
    raw.headline_text_status === "unreadable" ||
    raw.message_text_status === "mismatch" ||
    raw.message_text_status === "missing" ||
    raw.message_text_status === "unreadable"
  ) {
    // Confirmed text problems: meaning issues should already be critical defects;
    // otherwise require correction.
    if (defects.some((d) => d.category === "text_fidelity" && d.severity === "critical")) {
      return "critical_failure"
    }
    return "correction_required"
  }

  // Programmatic compare when expected texts are available via extraction only —
  // full expected compare happens in callers that have approved copy.
  void compareExtractedText

  if (raw.outcome === "critical_failure") return "critical_failure"
  if (raw.outcome === "correction_required") return "correction_required"
  if (!raw.pass) {
    const joined = [...raw.issues, ...defects.map((d) => d.description)].join(" ").toLowerCase()
    if (/^headline matches|^message matches/.test(joined)) {
      return "correction_required"
    }
    if (
      /unsafe|fabricat|wrong agency|incorrect contact|missing approved|invented badge/.test(
        joined
      )
    ) {
      return "critical_failure"
    }
    return "correction_required"
  }
  if (
    raw.outcome === "passed_with_notes" ||
    raw.notes?.length ||
    raw.creative_notes?.length
  ) {
    return "passed_with_notes"
  }
  if (raw.outcome === "passed" || !raw.outcome) return "passed"
  return "critical_failure"
}

// ---------------------------------------------------------------------------
// Calibrated approved-text fidelity (programmatic diff + QA model reconciliation)
// ---------------------------------------------------------------------------

export type ApprovedCopy = { headline?: string; message?: string }

/** Defect text that only complains about layout/format, never about words. */
const FORMATTING_ONLY_RE =
  /\b(line ?breaks?|new ?lines?|bullets?|bulleted|whitespace|spacing|capitali[sz]ation|capitali[sz]ed|upper ?case|lower ?case|punctuation|commas?|colons?|periods?|apostrophes?|hyphens?|dashes?|quotation|formatting|list (?:format|style|markers?)|wrapp?ed|wrapping)\b/i
const WORD_LEVEL_RE =
  /\b(missing|wrong words?|different words?|misspell\w*|typo|spelled|incorrect words?|extra (?:words?|instruction)|invent\w*|not present|omitted|changed (?:the )?(?:words?|meaning))\b/i
const READABILITY_RE =
  /\b(clipp\w*|cut ?off|cropped|overlap\w*|illegible|unreadable|blurr\w*|too small|low contrast|obscur\w*|hidden)\b/i

export function isFormattingOnlyTextComplaint(description: string): boolean {
  return FORMATTING_ONLY_RE.test(description) && !WORD_LEVEL_RE.test(description) && !READABILITY_RE.test(description)
}

type FieldWork = TextFieldVerdict & { diff: TextDiffResult | null }

function describeDiff(diff: TextDiffResult): string {
  const parts: string[] = []
  if (diff.criticalChanges.length) parts.push(`changed meaning words (${diff.criticalChanges.slice(0, 4).join("; ")})`)
  if (diff.typos.length) {
    parts.push(`misspelled (${diff.typos.slice(0, 3).map(([a, b]) => `${a} → ${b}`).join("; ")})`)
  }
  const missing = diff.missingWords.slice(0, 5)
  const added = diff.addedWords.slice(0, 5)
  if (missing.length) parts.push(`missing/changed: ${missing.join(" ")}`)
  if (added.length) parts.push(`unexpected: ${added.join(" ")}`)
  return parts.join("; ") || "wording differs"
}

function reconcileField(
  field: "headline" | "message",
  expectedRaw: string | undefined,
  extractedRaw: string | undefined,
  modelStatus: TextFidelityStatus | undefined,
  leadingPhrase?: string
): FieldWork {
  const expected = (expectedRaw || "").trim()
  const base = { field, expected, read: (extractedRaw || "").trim() }
  if (!expected) {
    return { ...base, severity: "none", status: "not_checked", confirmed: false, diff: null }
  }
  let extracted = base.read
  if (extracted && leadingPhrase) {
    // The reader sometimes folds the headline into the message block.
    const lead = fidelityTokens(leadingPhrase)
    const ex = fidelityTokens(extracted)
    const own = fidelityTokens(expected)
    const ownStartsWithLead = lead.length > 0 && own.slice(0, lead.length).join(" ") === lead.join(" ")
    if (
      lead.length > 0 &&
      !ownStartsWithLead &&
      ex.length > lead.length &&
      ex.slice(0, lead.length).join(" ") === lead.join(" ")
    ) {
      extracted = ex.slice(lead.length).join(" ")
    }
  }
  const modelBad =
    modelStatus === "mismatch" || modelStatus === "missing" || modelStatus === "unreadable"

  if (!extracted) {
    if (modelBad) {
      return { ...base, severity: "material", status: "mismatch", confirmed: true, diff: null }
    }
    return { ...base, severity: "none", status: "uncertain", confirmed: false, diff: null }
  }

  const diff = diffApprovedText(expected, extracted)
  if (diff.severity === "none") {
    return { ...base, severity: "none", status: "match", confirmed: false, diff }
  }
  if (diff.severity === "minor") {
    return { ...base, severity: "minor", status: "minor_diff", confirmed: false, diff }
  }
  const confirmed = diff.severity === "material" || modelBad
  return { ...base, severity: diff.severity, status: "mismatch", confirmed, diff }
}

function fieldDefect(f: FieldWork): InspectionDefect | null {
  if (f.status !== "mismatch") return null
  const label = f.field === "headline" ? "headline" : "on-graphic message"
  const detail = f.diff ? describeDiff(f.diff) : "text is missing or unreadable"
  const severity = f.severity === "material" ? "critical" : "major"
  return {
    category: "text_fidelity",
    severity,
    description: `The ${label} on the graphic does not match the approved text (${detail}).`,
    observation: `Approved: "${f.expected}" | Read on graphic: "${f.read || "(nothing readable)"}"`,
    suggestedCorrection: `Render the approved ${label} exactly as written, with no other wording: "${f.expected}"`,
    // The diff is deterministic given the read-back: always actionable for auto-revise.
    confidence: "high",
    location: f.field,
    source: "programmatic_text_diff",
  }
}

export function reconcileTextFidelity(
  raw: GraphicQaResult,
  approved: ApprovedCopy
): {
  textFidelity: InspectionTextFidelity | null
  rawAdjusted: GraphicQaResult
  defects: InspectionDefect[]
  notes: string[]
} {
  const headline = reconcileField(
    "headline",
    approved.headline,
    raw.extracted_headline,
    raw.headline_text_status as TextFidelityStatus
  )
  const message = reconcileField(
    "message",
    approved.message,
    raw.extracted_message,
    raw.message_text_status as TextFidelityStatus,
    approved.headline
  )
  const checked = [headline, message].filter((f) => f.status !== "not_checked")
  if (checked.length === 0) {
    return { textFidelity: null, rawAdjusted: raw, defects: [], notes: [] }
  }

  const rank = TEXT_DIFF_RANK
  const worst = checked.reduce<TextFieldVerdict["severity"]>(
    (w, f) => (rank[f.severity] > rank[w] ? f.severity : w),
    "none"
  )
  const unverified = checked.some((f) => f.status === "uncertain")
  const materiallyWrong = checked.some(
    (f) => f.status === "mismatch" && f.confirmed && (f.severity === "moderate" || f.severity === "material")
  )
  const strip = (f: FieldWork): TextFieldVerdict => ({
    field: f.field,
    severity: f.severity,
    status: f.status,
    confirmed: f.confirmed,
    expected: f.expected,
    read: f.read,
  })
  const textFidelity: InspectionTextFidelity = {
    headline: strip(headline),
    message: strip(message),
    worst,
    unverified,
    materiallyWrong,
  }

  const notes: string[] = []
  for (const f of checked) {
    if (f.status === "minor_diff" && f.diff) {
      notes.push(
        `Minor wording difference in the ${f.field} (${describeDiff(f.diff)}) — verify before posting.`
      )
    }
  }

  const realMismatch = checked.some((f) => f.status === "mismatch")
  const defects: InspectionDefect[] = []
  for (const f of checked) {
    const d = fieldDefect(f)
    if (d) defects.push(d)
  }

  // Reconcile the model's own text complaints against the programmatic result.
  const textOk = !realMismatch && !unverified
  const allExact = textOk && checked.every((f) => f.status === "match")
  let overridden = false
  const modelDefects: InspectionDefect[] = []
  const rawDefects: InspectionDefect[] =
    raw.defects?.length > 0
      ? raw.defects.map((d) => ({
          category: d.category,
          severity: d.severity,
          description: d.description,
          location: d.location,
          suggestedCorrection: d.suggestedCorrection,
          confidence: d.confidence,
          observation: d.evidence,
        }))
      : []
  for (const d of rawDefects) {
    if (d.category !== "text_fidelity" || realMismatch) {
      modelDefects.push(d)
      continue
    }
    if (isFormattingOnlyTextComplaint(d.description)) {
      overridden = true // layout/format nit — not a defect
      continue
    }
    if (allExact && !READABILITY_RE.test(d.description) && (d.severity === "critical" || d.severity === "major")) {
      // The read-back equals the approved copy; the model's complaint contradicts its own extraction.
      overridden = true
      notes.push(`QA flagged a text concern that the read-back did not confirm: ${d.description}`)
      continue
    }
    modelDefects.push(d)
  }

  const wasNonMatchRaw =
    raw.headline_text_status !== "match" || raw.message_text_status !== "match"
  if (textOk && wasNonMatchRaw && checked.every((f) => f.status === "match" || f.status === "minor_diff")) {
    overridden = true
  }

  const mapStatus = (f: FieldWork, original: TextFidelityStatus): TextFidelityStatus => {
    if (f.status === "not_checked") return original
    if (f.status === "match" || f.status === "minor_diff") return "match"
    if (f.status === "uncertain") return "uncertain"
    return "mismatch"
  }

  if (rawDefects.length === 0) {
    // No structured defects: issues[] become major "other" defects. Drop format-only text complaints.
    for (const issue of raw.issues || []) {
      if (/matches approved|supports the safety|not overcrowded/i.test(issue)) continue
      if (textOk && isFormattingOnlyTextComplaint(issue)) {
        overridden = true
        continue
      }
      modelDefects.push({
        category: "other",
        severity: "major",
        description: issue,
        confidence: "medium",
      })
    }
  }

  const remaining = [...modelDefects, ...defects]
  const blocking = remaining.some((d) => d.severity === "critical" || d.severity === "major")
  let rawAdjusted: GraphicQaResult = {
    ...raw,
    headline_text_status: mapStatus(headline, raw.headline_text_status),
    message_text_status: mapStatus(message, raw.message_text_status),
    defects: [],
  }
  if (
    overridden &&
    textOk &&
    !blocking &&
    !raw.accidental_logo &&
    raw.outcome !== "inspection_unavailable"
  ) {
    // The only thing holding this graphic back was a text nit the programmatic diff disproved.
    const anyNotes =
      remaining.length > 0 ||
      notes.length > 0 ||
      Boolean(raw.notes?.length) ||
      Boolean(raw.creative_notes?.length)
    rawAdjusted = {
      ...rawAdjusted,
      pass: true,
      outcome: anyNotes ? "passed_with_notes" : "passed",
      issues: [],
    }
  }

  return { textFidelity, rawAdjusted, defects: remaining, notes }
}

export function toInspection(
  rawIn: GraphicQaResult,
  model: string,
  approved?: ApprovedCopy
): GraphicInspection {
  let raw = rawIn
  let fidelity: InspectionTextFidelity | undefined
  let fidelityNotes: string[] = []
  let preDefects: InspectionDefect[] | null = null
  if (approved && (approved.headline?.trim() || approved.message?.trim())) {
    const rec = reconcileTextFidelity(rawIn, approved)
    if (rec.textFidelity) {
      fidelity = rec.textFidelity
      fidelityNotes = rec.notes
      raw = rec.rawAdjusted
      preDefects = rec.defects
    }
  }

  let defects: InspectionDefect[] =
    preDefects !== null
      ? preDefects
      : raw.defects?.length > 0
        ? raw.defects.map((d) => ({
            category: d.category,
            severity: d.severity,
            description: d.description,
            location: d.location,
            suggestedCorrection: d.suggestedCorrection,
            confidence: d.confidence,
            observation: d.evidence,
          }))
        : (raw.issues || [])
            .filter((issue) => !/matches approved|supports the safety|not overcrowded/i.test(issue))
            .map((issue) => ({
              category: "other" as const,
              severity: "major" as const,
              description: issue,
              confidence: "medium" as const,
            }))

  defects = demoteUnsupportedCriticals(defects)

  let outcome = deriveOutcome(raw, defects)

  const hasCritical =
    raw.accidental_logo || defects.some((d) => d.severity === "critical")

  if (hasCritical) {
    outcome = "critical_failure"
  } else if (needsHumanReviewForUnresolvedSafety(defects)) {
    outcome = "human_review_required"
  } else if (outcome === "critical_failure" && !hasCritical) {
    outcome = "correction_required"
  } else if (
    outcome === "correction_required" ||
    outcome === "human_review_required" ||
    outcome === "inspection_unavailable"
  ) {
    // keep
  } else if (!raw.pass) {
    outcome = "correction_required"
  }

  if (outcome === "passed" && fidelityNotes.length > 0) outcome = "passed_with_notes"

  const pass = outcome === "passed" || outcome === "passed_with_notes"

  return {
    outcome,
    pass,
    accidentalLogo: Boolean(raw.accidental_logo),
    defects,
    issues: defects.map((d) => d.description),
    notes: [...(raw.notes || []), ...(raw.creative_notes || []), ...fidelityNotes],
    model,
    inspectedAt: new Date().toISOString(),
    ...(fidelity ? { textFidelity: fidelity } : {}),
  }
}

/**
 * When no agency logo was supplied, drop "missing logo" complaints and
 * demote airbag/prohibition icons mistaken for invented agency seals.
 */
export function applyLogoExpectationGuards(
  inspection: GraphicInspection,
  hasLogo: boolean
): GraphicInspection {
  let defects = [...inspection.defects]
  let accidentalLogo = inspection.accidentalLogo

  if (!hasLogo) {
    defects = defects.filter(
      (d) =>
        !/\bmissing (?:expected )?logo\b|\blogo (?:is )?missing\b|\bno logo present\b/i.test(
          d.description
        )
    )

    // Weekly Campaigns (and any reserve-corner path) leave clear space for a
    // post-paste logo. Vision models often flag that as an "empty logo box" /
    // accidental_logo — that must not kill the graphic before SaferU pastes.
    const reservedCornerFalsePositive = (text: string) =>
      /\b(?:empty|blank|white|reserved|placeholder)\b.{0,40}\b(?:logo|brand|corner|box)\b|\blogo (?:placeholder|box|reserve)/i.test(
        text
      )

    if (
      accidentalLogo &&
      (defects.length === 0 ||
        defects.every((d) =>
          reservedCornerFalsePositive(
            `${d.description} ${d.observation || ""} ${d.location || ""}`
          )
        ))
    ) {
      accidentalLogo = false
    }
    defects = defects.filter(
      (d) =>
        !(
          d.category === "agency_branding" &&
          reservedCornerFalsePositive(
            `${d.description} ${d.observation || ""} ${d.location || ""}`
          )
        )
    )

    const airbagFalsePositive = defects.some((d) =>
      /\bairbag\b/i.test(`${d.description} ${d.observation || ""} ${d.location || ""}`)
    )
    if (airbagFalsePositive && accidentalLogo) {
      accidentalLogo = false
      defects = defects.filter(
        (d) =>
          !(
            d.category === "agency_branding" &&
            /\bairbag\b/i.test(`${d.description} ${d.observation || ""} ${d.location || ""}`)
          )
      )
    }
  }

  const hasCritical =
    accidentalLogo || defects.some((d) => d.severity === "critical")
  let outcome = inspection.outcome
  if (hasCritical) {
    outcome = "critical_failure"
  } else if (outcome === "critical_failure") {
    outcome = defects.length > 0 ? "correction_required" : "passed_with_notes"
  } else if (
    !hasLogo &&
    defects.length === 0 &&
    (outcome === "correction_required" || outcome === "critical_failure")
  ) {
    outcome = "passed"
  }

  const pass = outcome === "passed" || outcome === "passed_with_notes"
  return {
    ...inspection,
    defects,
    accidentalLogo,
    outcome,
    pass,
    issues: defects.map((d) => d.description),
  }
}

/**
 * Weekly Campaigns brand the graphic with SaferU, not a police or fire seal.
 * A vision model that calls that wordmark the "wrong agency logo" is a false failure.
 */
export function isMisidentifiedExpectedLogo(text: string, expectedLogoName: string): boolean {
  const name = expectedLogoName.trim()
  if (!name) return false
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  if (!new RegExp(escaped, "i").test(text)) return false
  return /not the expected agency logo|wrong agency logo|not (?:an |the )?(?:official |expected )?(?:agency|department) logo/i.test(
    text
  )
}

/**
 * When SaferU pastes the official logo after the picture is made (customer Graphic
 * Studio agency logo, campaign SaferU mark), size and corner come from that paste.
 * A vision complaint about "reasonably large" or "bottom-right" must not blank it.
 */
export function isCompositedLogoLayoutComplaint(text: string): boolean {
  if (!/\blogo\b/i.test(text)) return false
  return /bottom-right|bottom-left|reasonably large|too small|smaller than|logo size|logo placement|not in the expected|expected (?:corner|location)|wrong corner|scale/i.test(
    text
  )
}

export function dismissCompositedLogoLayoutComplaints(
  inspection: GraphicInspection
): GraphicInspection {
  const defects = inspection.defects.filter(
    (defect) =>
      !isCompositedLogoLayoutComplaint(
        `${defect.description} ${defect.observation || ""} ${defect.location || ""}`
      )
  )
  if (defects.length === inspection.defects.length) return inspection
  const accidentalLogo =
    inspection.accidentalLogo &&
    defects.some((defect) => defect.category === "agency_branding" && defect.severity === "critical")
  const hasCritical = accidentalLogo || defects.some((defect) => defect.severity === "critical")
  let outcome = inspection.outcome
  if (hasCritical) outcome = "critical_failure"
  else if (defects.length === 0) outcome = "passed"
  else if (
    outcome === "critical_failure" ||
    outcome === "passed" ||
    outcome === "passed_with_notes"
  ) {
    outcome = "correction_required"
  }
  const pass = outcome === "passed" || outcome === "passed_with_notes"
  return {
    ...inspection,
    defects,
    accidentalLogo,
    outcome,
    pass,
    issues: defects.map((defect) => defect.description),
  }
}

export function dismissExpectedLogoIdentityComplaints(
  inspection: GraphicInspection,
  expectedLogoName?: string | null
): GraphicInspection {
  const name = expectedLogoName?.trim()
  if (!name) return inspection
  const defects = inspection.defects.filter(
    (defect) =>
      !isMisidentifiedExpectedLogo(
        `${defect.description} ${defect.observation || ""}`,
        name
      )
  )
  if (defects.length === inspection.defects.length) return inspection
  const accidentalLogo = defects.some(
    (defect) => defect.category === "agency_branding" && defect.severity === "critical"
  )
  const hasCritical = accidentalLogo || defects.some((defect) => defect.severity === "critical")
  let outcome = inspection.outcome
  if (hasCritical) outcome = "critical_failure"
  else if (defects.length === 0) outcome = "passed"
  else if (outcome === "critical_failure" || outcome === "passed" || outcome === "passed_with_notes") {
    outcome = "correction_required"
  }
  const pass = outcome === "passed" || outcome === "passed_with_notes"
  return {
    ...inspection,
    defects,
    accidentalLogo,
    outcome,
    pass,
    issues: defects.map((defect) => defect.description),
  }
}
