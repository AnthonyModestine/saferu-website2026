import "server-only"

import type { AiResult } from "@/lib/ai-result"
import {
  MAX_CORRECTION_ATTEMPTS,
  MAX_GENERATION_ATTEMPTS,
  TEXT_FIDELITY_MAX_AUTO_REVISIONS,
} from "@/lib/graphic-studio/constants"
import { generateSafetyArtwork } from "@/lib/graphic-studio/generate-image"
import {
  graphicTextReviewDecision,
  MIN_USABLE_GRAPHIC_BYTES,
} from "@/lib/graphic-studio/graphic-billing"
import {
  customerGraphicReviewFallback,
  inspectionHasHardSafetyBlock,
  inspectionIsShipable,
  inspectionIsTextOnlyIssue,
  inspectionNeedsCorrection,
  inspectionUnavailable,
  type GraphicInspection,
} from "@/lib/graphic-studio/inspection-types"
import { loadLogoAsset, bufferToDataUrl } from "@/lib/graphic-studio/logo-assets"
import {
  buildCorrectionInstruction,
  qaSafetyGraphicInspection,
} from "@/lib/graphic-studio/qa"
import { researchSafetyGraphic } from "@/lib/graphic-studio/research"
import {
  pasteAgencyLogoAfterMessagingQa,
  reviseSafetyGraphicBuffer,
} from "@/lib/graphic-studio/revise-image"
import type { SafetyResearchResult } from "@/lib/graphic-studio/schemas"
import type { CreativeStrategy } from "@/lib/ai-intelligence/creative-strategy"
import { resolveImageModelAndQuality } from "@/lib/ai-config/phase2"
import { normalizeAgencyLogoScale } from "@/lib/agency-logo-size"

/** Combined end-to-end wall clock for generate + corrections (ms). */
export const GENERATION_DEADLINE_MS = 240_000

export type GeneratedSafetyGraphic = {
  imageDataUrl: string
  generationModel: string
  qaPassed: boolean
  qaIssues: string[]
  inspectionOutcome?: GraphicInspection["outcome"]
  promptUsed?: string
  correctionsAttempted?: number
  /** Internal asset retained when inspection unavailable — never ship as verified. */
  unverifiedAssetPreserved?: boolean
  /** True when the agency logo asset was loaded and applied (exact paste or model-placed). */
  logoApplied?: boolean
  /**
   * True when messaging QA blocked the Agency Settings logo paste.
   * Route should not blame Agency Settings for a missing logo in this case.
   */
  logoHeldForMessaging?: boolean
  /**
   * Prominent customer-facing warning: the graphic is delivered but its approved text
   * could not be fully verified / corrected. Null or absent when clean.
   */
  reviewWarning?: string | null
  /** False when the delivered graphic has confirmed materially wrong text — do NOT charge. */
  billable?: boolean
  /** Compact text-fidelity summary for telemetry / support. */
  textFidelityReason?: "verified" | "unverified" | "possible_text_issue" | "materially_wrong_text"
}

export { TEXT_FIDELITY_MAX_AUTO_REVISIONS, researchSafetyGraphic, type SafetyResearchResult }

function graphicIsDeliverable(buffer: Buffer | null | undefined): buffer is Buffer {
  return Boolean(buffer && buffer.length >= MIN_USABLE_GRAPHIC_BYTES)
}

function deliverWithReview(
  buffer: Buffer,
  opts: {
    model: string
    prompt: string
    corrections: number
    logoApplied: boolean
    logoHeldForMessaging?: boolean
    inspection: GraphicInspection
    billable: boolean
    warning: string
    textFidelityReason: GeneratedSafetyGraphic["textFidelityReason"]
  }
): AiResult<GeneratedSafetyGraphic> {
  console.warn(
    `[graphic-studio] Delivering with review warning (${opts.textFidelityReason}); billable=${opts.billable}; logoApplied=${opts.logoApplied}`
  )
  return {
    ok: true,
    data: {
      imageDataUrl: bufferToDataUrl(buffer),
      generationModel: opts.model,
      qaPassed: false,
      qaIssues: opts.inspection.issues,
      inspectionOutcome: opts.inspection.outcome,
      promptUsed: opts.prompt,
      correctionsAttempted: opts.corrections,
      logoApplied: opts.logoApplied,
      logoHeldForMessaging: opts.logoHeldForMessaging,
      reviewWarning: opts.warning,
      billable: opts.billable,
      textFidelityReason: opts.textFidelityReason,
      unverifiedAssetPreserved: opts.inspection.outcome === "inspection_unavailable",
    },
  }
}

/** Messaging correctness must pass before we paste the Agency Settings logo. */
function inspectionBlocksLogoPaste(inspection: GraphicInspection): boolean {
  if (inspectionIsShipable(inspection)) return false
  if (inspectionUnavailable(inspection)) return true
  if (inspectionHasHardSafetyBlock(inspection)) return true
  if (inspectionIsTextOnlyIssue(inspection)) return true
  const tf = inspection.textFidelity
  if (tf && (tf.materiallyWrong || tf.unverified || tf.worst !== "none")) return true
  return inspection.defects.some(
    (d) =>
      (d.category === "text_fidelity" ||
        d.category === "message_clarity" ||
        d.category === "readability") &&
      (d.severity === "critical" || d.severity === "major")
  )
}

function messagingReviewWarning(
  inspection: GraphicInspection,
  decision: ReturnType<typeof graphicTextReviewDecision>
): string {
  const held =
    "SaferU has not pasted your agency logo yet because the on-graphic wording still needs a fix."
  if (decision.warning) {
    return `${decision.warning} ${held}`
  }
  const fallback = customerGraphicReviewFallback(inspection)
  return `${fallback.warning} ${held}`
}

export async function generateSafetyGraphic(opts: {
  approvedHeadline: string
  approvedMessage: string
  messageFormat?: string
  visualConcept: string
  importantVisualDetails: string[]
  visualNotes?: string
  style: string
  agencyLogoUrl?: string | null
  topic?: string
  audience?: string
  creativeStrategy?: CreativeStrategy | null
  deadlineMs?: number
  /**
   * When agencyLogoUrl is null/omitted, optionally reserve a corner for later
   * programmatic branding. Customer Graphic Studio does not pass this.
   */
  reserveBrandCorner?: "bottom-left" | "bottom-right" | "either-bottom" | null
  /**
   * Preferred corner when agencyLogoUrl is set.
   * Customer Graphic Studio leaves unset → bottom-right (unchanged).
   */
  logoCorner?: "bottom-left" | "bottom-right" | null
  /**
   * Agency Settings logo scale for customer Graphic Studio paste.
   * Percent of graphic width (8–24) or legacy small/medium/large.
   */
  logoSize?: number | "small" | "medium" | "large" | null
  /** Weekly Campaigns only. Omitted by customer Graphic Studio. */
  imageModel?: string | null
  /** Weekly Campaigns only. Names the logo the vision check must accept. */
  expectedLogoName?: string | null
  /**
   * Weekly Campaigns only. Keep the image the model made with the attached logo.
   * Customer Graphic Studio omits this and still runs its own correction passes.
   */
  keepModelGraphic?: boolean
  /**
   * Weekly Campaigns only. The logo may be recolored so it stays visible,
   * and it must not sit on a white plate. Customer Graphic Studio leaves this unset.
   */
  adaptLogoColor?: boolean
  /**
   * Weekly Campaigns only. The image model chooses how the words sit.
   * Customer Graphic Studio leaves this unset.
   */
  glanceableCopy?: boolean
}): Promise<AiResult<GeneratedSafetyGraphic>> {
  const logo = await loadLogoAsset(opts.agencyLogoUrl)
  let lastIssues: string[] = []
  let lastOutcome: GraphicInspection["outcome"] | undefined
  let lastInspection: GraphicInspection | null = null
  let lastBuffer: Buffer | null = null
  let lastModel = resolveImageModelAndQuality().model
  let lastPrompt = ""
  let lastLogoApplied = Boolean(logo) && Boolean(opts.adaptLogoColor)
  let correctionsUsed = 0
  const started = Date.now()
  const deadlineMs = opts.deadlineMs ?? GENERATION_DEADLINE_MS
  /** Customer Press Center path: exact Agency Settings paste after messaging QA. */
  const customerExactLogo = Boolean(logo) && !opts.adaptLogoColor && !opts.keepModelGraphic
  const logoSize = normalizeAgencyLogoScale(opts.logoSize)

  const timeLeft = () => deadlineMs - (Date.now() - started)

  for (let attempt = 1; attempt <= MAX_GENERATION_ATTEMPTS; attempt++) {
    if (timeLeft() < 15_000) break

    const artworkResult = await generateSafetyArtwork({
      approvedHeadline: opts.approvedHeadline,
      approvedMessage: opts.approvedMessage,
      messageFormat: opts.messageFormat,
      visualConcept: opts.visualConcept,
      importantVisualDetails: opts.importantVisualDetails,
      visualNotes: opts.visualNotes,
      style: opts.style,
      logo,
      topic: opts.topic,
      audience: opts.audience,
      creativeStrategy: opts.creativeStrategy,
      reserveBrandCorner: logo ? null : opts.reserveBrandCorner ?? null,
      logoCorner: logo ? opts.logoCorner ?? null : null,
      imageModel: opts.imageModel,
      adaptLogoColor: opts.adaptLogoColor,
      glanceableCopy: opts.glanceableCopy,
    })
    if (!artworkResult.ok) return artworkResult

    let buffer = artworkResult.data.buffer
    lastModel = artworkResult.data.model
    lastBuffer = buffer
    lastPrompt = artworkResult.data.promptUsed
    lastLogoApplied =
      typeof artworkResult.data.logoApplied === "boolean"
        ? artworkResult.data.logoApplied
        : Boolean(logo) && Boolean(opts.adaptLogoColor)

    // Messaging QA before logo paste: logo is not on the artwork yet for customerExactLogo.
    let inspectionResult = await qaSafetyGraphicInspection({
      artwork: buffer,
      approvedHeadline: opts.approvedHeadline,
      approvedMessage: opts.approvedMessage,
      hasLogo: lastLogoApplied,
      expectedLogoName: opts.expectedLogoName,
      logoPlacedBySaferU: lastLogoApplied && !opts.adaptLogoColor,
    })
    if (!inspectionResult.ok) {
      // Rare hard QA transport failure — still keep artwork for the customer.
      if (graphicIsDeliverable(buffer) && !opts.keepModelGraphic) {
        return deliverWithReview(buffer, {
          model: lastModel,
          prompt: lastPrompt,
          corrections: correctionsUsed,
          logoApplied: lastLogoApplied,
          logoHeldForMessaging: customerExactLogo,
          inspection: {
            outcome: "inspection_unavailable",
            pass: false,
            accidentalLogo: false,
            defects: [],
            issues: [inspectionResult.detail || "Quality inspection failed."],
            notes: [],
            model: lastModel,
            inspectedAt: new Date().toISOString(),
          },
          billable: true,
          warning:
            "Review required — SaferU could not finish the automatic quality check on this graphic. Read every word and check the picture carefully before posting." +
            (customerExactLogo
              ? " Your agency logo was not pasted until messaging can be verified."
              : ""),
          textFidelityReason: "unverified",
        })
      }
      return {
        ok: false,
        reason: "qa_failed",
        detail: inspectionResult.detail || "Quality inspection failed.",
      }
    }

    let inspection = inspectionResult.data
    lastIssues = inspection.issues
    lastOutcome = inspection.outcome
    lastInspection = inspection

    if (opts.keepModelGraphic && graphicIsDeliverable(buffer)) {
      return {
        ok: true,
        data: {
          imageDataUrl: bufferToDataUrl(buffer),
          generationModel: lastModel,
          qaPassed: inspectionIsShipable(inspection),
          qaIssues: inspection.issues,
          inspectionOutcome: inspection.outcome,
          promptUsed: lastPrompt,
          correctionsAttempted: 0,
          logoApplied: lastLogoApplied,
          reviewWarning: null,
          billable: true,
          textFidelityReason: inspectionIsShipable(inspection) ? "verified" : "unverified",
        },
      }
    }

    while (
      inspectionNeedsCorrection(inspection) &&
      correctionsUsed <
        (inspectionIsTextOnlyIssue(inspection)
          ? Math.min(MAX_CORRECTION_ATTEMPTS, TEXT_FIDELITY_MAX_AUTO_REVISIONS)
          : MAX_CORRECTION_ATTEMPTS) &&
      timeLeft() > 20_000
    ) {
      correctionsUsed += 1
      const correction = buildCorrectionInstruction(inspection)
      console.warn(
        `[graphic-studio] Targeted correction ${correctionsUsed}/${MAX_CORRECTION_ATTEMPTS}:`,
        correction.slice(0, 240)
      )

      const revised = await reviseSafetyGraphicBuffer({
        currentBuffer: buffer,
        editRequest: correction,
        approvedHeadline: opts.approvedHeadline,
        approvedMessage: opts.approvedMessage,
        logo: customerExactLogo ? null : logo,
        skipQa: true,
        // Keep corner clear; paste only after messaging passes (customerExactLogo).
        lockExactLogo: customerExactLogo || (Boolean(logo) && !opts.adaptLogoColor),
        deferLogoPaste: customerExactLogo,
        logoSize,
      })
      if (!revised.ok) break

      buffer = revised.data.buffer
      lastBuffer = buffer
      lastModel = revised.data.model
      // Logo remains unpasted during the customer messaging loop.
      if (!customerExactLogo && Boolean(logo) && !opts.adaptLogoColor) {
        lastLogoApplied = /exact-logo/i.test(revised.data.model) || lastLogoApplied
      }

      inspectionResult = await qaSafetyGraphicInspection({
        artwork: buffer,
        approvedHeadline: opts.approvedHeadline,
        approvedMessage: opts.approvedMessage,
        hasLogo: lastLogoApplied,
        expectedLogoName: opts.expectedLogoName,
        logoPlacedBySaferU: lastLogoApplied && !opts.adaptLogoColor,
      })
      if (!inspectionResult.ok) break
      inspection = inspectionResult.data
      lastIssues = inspection.issues
      lastOutcome = inspection.outcome
      lastInspection = inspection
    }

    if (inspectionIsShipable(inspection)) {
      // Messaging verified — now paste the exact Agency Settings logo (customer path).
      if (customerExactLogo && logo) {
        // Auto-pick the quieter bottom corner so we don't cover words/subjects.
        const pasted = await pasteAgencyLogoAfterMessagingQa(
          buffer,
          logo,
          "auto",
          logoSize
        )
        buffer = pasted.buffer
        lastBuffer = buffer
        lastLogoApplied = pasted.logoApplied
        if (pasted.logoApplied) {
          lastModel = `${lastModel}+exact-logo`
        }
      }

      return {
        ok: true,
        data: {
          imageDataUrl: bufferToDataUrl(buffer),
          generationModel: lastModel,
          qaPassed: true,
          qaIssues: inspection.notes.length ? inspection.notes : [],
          inspectionOutcome: inspection.outcome,
          promptUsed: lastPrompt,
          correctionsAttempted: correctionsUsed,
          logoApplied: lastLogoApplied,
          reviewWarning: null,
          billable: true,
          textFidelityReason: "verified",
        },
      }
    }

    // Messaging still wrong after the correction budget: do NOT paste the logo onto bad copy.
    // Deliver for edit / review; withhold charge when wording is confirmed materially wrong.
    if (inspectionBlocksLogoPaste(inspection) && graphicIsDeliverable(buffer)) {
      const decision = graphicTextReviewDecision(inspection)
      const hardSafety = inspectionHasHardSafetyBlock(inspection)
      const fallback = customerGraphicReviewFallback(inspection)
      const billable = hardSafety
        ? false
        : inspectionIsTextOnlyIssue(inspection)
          ? decision.billable
          : fallback.billable
      const textFidelityReason = hardSafety
        ? "materially_wrong_text"
        : inspectionIsTextOnlyIssue(inspection)
          ? decision.reason
          : fallback.textFidelityReason
      const warning = customerExactLogo
        ? messagingReviewWarning(inspection, decision)
        : decision.warning || fallback.warning

      return deliverWithReview(buffer, {
        model: lastModel,
        prompt: lastPrompt,
        corrections: correctionsUsed,
        logoApplied: lastLogoApplied,
        logoHeldForMessaging: customerExactLogo,
        inspection,
        billable,
        warning,
        textFidelityReason,
      })
    }

    if (inspectionUnavailable(inspection)) {
      console.warn(
        `[graphic-studio] QA unavailable attempt ${attempt}/${MAX_GENERATION_ATTEMPTS}:`,
        inspection.issues.join("; ")
      )
      if (attempt < MAX_GENERATION_ATTEMPTS && timeLeft() > 30_000) continue
      // Final attempt: deliver rather than blank paid artwork — still no logo until verified.
      if (graphicIsDeliverable(buffer)) {
        const fallback = customerGraphicReviewFallback(inspection)
        return deliverWithReview(buffer, {
          model: lastModel,
          prompt: lastPrompt,
          corrections: correctionsUsed,
          logoApplied: lastLogoApplied,
          logoHeldForMessaging: customerExactLogo,
          inspection,
          billable: fallback.billable,
          warning: customerExactLogo
            ? `${fallback.warning} Your agency logo was not pasted until messaging can be verified.`
            : fallback.warning,
          textFidelityReason: fallback.textFidelityReason,
        })
      }
      break
    }

    console.warn(
      `[graphic-studio] QA failed attempt ${attempt}/${MAX_GENERATION_ATTEMPTS}:`,
      inspection.issues.join("; ") || inspection.outcome
    )
    if (attempt < MAX_GENERATION_ATTEMPTS && timeLeft() > 30_000) continue

    // Exhausted retries: still deliver usable artwork with a review warning (no logo on bad messaging).
    if (graphicIsDeliverable(buffer)) {
      const fallback = customerGraphicReviewFallback(inspection)
      return deliverWithReview(buffer, {
        model: lastModel,
        prompt: lastPrompt,
        corrections: correctionsUsed,
        logoApplied: lastLogoApplied,
        logoHeldForMessaging: customerExactLogo && inspectionBlocksLogoPaste(inspection),
        inspection,
        billable: fallback.billable,
        warning:
          customerExactLogo && inspectionBlocksLogoPaste(inspection)
            ? `${fallback.warning} SaferU has not pasted your agency logo yet because the graphic still needs a fix.`
            : fallback.warning,
        textFidelityReason: fallback.textFidelityReason,
      })
    }
  }

  // Deadline / attempt exhaustion with a usable buffer from an earlier attempt.
  if (graphicIsDeliverable(lastBuffer) && lastInspection) {
    const fallback = customerGraphicReviewFallback(lastInspection)
    const held = customerExactLogo && inspectionBlocksLogoPaste(lastInspection)
    return deliverWithReview(lastBuffer, {
      model: lastModel,
      prompt: lastPrompt,
      corrections: correctionsUsed,
      logoApplied: lastLogoApplied,
      logoHeldForMessaging: held,
      inspection: lastInspection,
      billable: fallback.billable,
      warning: held
        ? `${fallback.warning} SaferU has not pasted your agency logo yet because the graphic still needs a fix.`
        : fallback.warning,
      textFidelityReason: fallback.textFidelityReason,
    })
  }

  if (graphicIsDeliverable(lastBuffer)) {
    return deliverWithReview(lastBuffer, {
      model: lastModel,
      prompt: lastPrompt,
      corrections: correctionsUsed,
      logoApplied: lastLogoApplied,
      logoHeldForMessaging: customerExactLogo,
      inspection: {
        outcome: lastOutcome || "inspection_unavailable",
        pass: false,
        accidentalLogo: false,
        defects: [],
        issues: lastIssues,
        notes: [],
        model: lastModel,
        inspectedAt: new Date().toISOString(),
      },
      billable: true,
      warning:
        "Review required — SaferU could not finish verifying this graphic. Check it carefully before posting." +
        (customerExactLogo
          ? " Your agency logo was not pasted until messaging can be verified."
          : ""),
      textFidelityReason: "unverified",
    })
  }

  if (lastOutcome === "inspection_unavailable") {
    return {
      ok: false,
      reason: "qa_failed",
      detail:
        lastIssues.join(" ") ||
        "Quality inspection was unavailable. The graphic was not released as verified.",
    }
  }

  return {
    ok: false,
    reason: "qa_failed",
    detail:
      lastIssues.join(" ") ||
      "Could not generate a graphic that passed safety and quality inspection.",
  }
}
