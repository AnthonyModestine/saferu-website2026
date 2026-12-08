import "server-only"

import { toFile } from "openai"
import type { AiResult } from "@/lib/ai-result"
import { resolveImageModelAndQuality } from "@/lib/ai-config/phase2"
import { GRAPHIC_SIZE } from "@/lib/graphic-studio/constants"
import { graphicTextReviewDecision } from "@/lib/graphic-studio/graphic-billing"
import {
  inspectionIsShipable,
  inspectionIsTextOnlyIssue,
  inspectionUnavailable,
  type GraphicInspection,
} from "@/lib/graphic-studio/inspection-types"
import {
  loadLogoAsset,
  dataUrlToBuffer,
  bufferToDataUrl,
  type LogoAsset,
} from "@/lib/graphic-studio/logo-assets"
import { compositeAgencyLogo } from "@/lib/graphic-studio/logo-composite"
import { normalizeAgencyLogoScale } from "@/lib/agency-logo-size"
import { buildReviseImagePrompt } from "@/lib/graphic-studio/prompts"
import { qaSafetyGraphicInspection } from "@/lib/graphic-studio/qa"

/** gpt-image-2.5-sunburst supports 2048x1152; OpenAI SDK types may lag behind. */
const IMAGE_SIZE = GRAPHIC_SIZE as "1536x1024"

export type RevisedSafetyGraphic = {
  imageDataUrl: string
  generationModel: string
  qaPassed: boolean
  qaIssues: string[]
  inspectionOutcome?: GraphicInspection["outcome"]
  /** Prominent warning when the revised graphic's wording could not be fully verified. */
  reviewWarning?: string | null
}

async function pasteExactLogo(
  artwork: Buffer,
  logo: LogoAsset,
  placement: "bottom-left" | "bottom-right" | "auto" = "auto",
  size: number | "small" | "medium" | "large" = 16
): Promise<Buffer> {
  try {
    return await compositeAgencyLogo(artwork, logo.buffer, {
      placement,
      size,
      scrubUnderlay: true,
    })
  } catch {
    return compositeAgencyLogo(artwork, logo.buffer, {
      placement,
      size,
      scrubUnderlay: false,
    })
  }
}

export async function reviseSafetyGraphicBuffer(opts: {
  currentBuffer: Buffer
  editRequest: string
  approvedHeadline: string
  approvedMessage: string
  logo?: LogoAsset | null
  skipQa?: boolean
  replaceWords?: boolean
  /**
   * Exact Agency Settings logo path: do not send the logo to the image model;
   * keep the brand corner clear. Paste unless deferLogoPaste is set.
   */
  lockExactLogo?: boolean
  /**
   * When lockExactLogo is true, keep the reserved corner clear but do not paste yet.
   * Used by the customer generate loop: messaging QA/revise first, logo paste last.
   */
  deferLogoPaste?: boolean
  /** Agency Settings logo scale percent (8–24) or legacy preset. */
  logoSize?: number | "small" | "medium" | "large" | null
}): Promise<AiResult<{ buffer: Buffer; model: string }>> {
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) return { ok: false, reason: "missing_api_key" }

  const editRequest = opts.editRequest.trim()
  if (editRequest.length < 4) return { ok: false, reason: "empty_input" }

  const { model, quality } = resolveImageModelAndQuality()
  const lockExactLogo = Boolean(opts.lockExactLogo)
  const deferLogoPaste = Boolean(opts.deferLogoPaste)
  const logoSize = normalizeAgencyLogoScale(opts.logoSize)
  const prompt = buildReviseImagePrompt({
    editRequest,
    approvedHeadline: opts.approvedHeadline,
    approvedMessage: opts.approvedMessage,
    hasLogo: lockExactLogo ? false : Boolean(opts.logo),
    replaceWords: opts.replaceWords,
    exactLogoAfter: lockExactLogo,
  })

  try {
    const { default: OpenAI } = await import("openai")
    const openai = new OpenAI({ apiKey })

    // Prefer PNG bytes — avoid re-encoding JPEG when the buffer is already PNG.
    const graphicFile = await toFile(opts.currentBuffer, "current-graphic.png", {
      type: "image/png",
    })
    const images = [graphicFile]

    // Customer exact-logo path pastes after messaging QA — do not hand the logo to the model.
    if (opts.logo && !lockExactLogo) {
      const ext =
        opts.logo.mimeType.includes("jpeg") || opts.logo.mimeType.includes("jpg")
          ? "jpg"
          : "png"
      images.push(
        await toFile(opts.logo.buffer, `agency-logo.${ext}`, { type: opts.logo.mimeType })
      )
    }

    const response = await openai.images.edit({
      model,
      image: images,
      prompt,
      n: 1,
      size: IMAGE_SIZE,
      quality: quality as "high",
    })

    const b64 = response.data?.[0]?.b64_json
    if (!b64) return { ok: false, reason: "empty_response" }

    let buffer = Buffer.from(b64, "base64")
    let pastedExactLogo = false
    if (lockExactLogo && opts.logo && !deferLogoPaste) {
      try {
        buffer = await pasteExactLogo(buffer, opts.logo, "auto", logoSize)
        pastedExactLogo = true
      } catch (err) {
        // Keep the revised artwork — caller can warn that branding is missing.
        const detail = err instanceof Error ? err.message : String(err)
        console.error(
          "[graphic-studio/revise] logo composite failed; delivering unbranded revision:",
          detail
        )
      }
    }

    return {
      ok: true,
      data: {
        buffer,
        model: pastedExactLogo
          ? `${model}+revise+exact-logo`
          : lockExactLogo
            ? `${model}+revise+logo-pending`
            : `${model}+revise`,
      },
    }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    console.error("[graphic-studio/revise]", detail)
    return { ok: false, reason: "openai_error", detail }
  }
}

/** Paste the Agency Settings logo after messaging QA has passed. */
export async function pasteAgencyLogoAfterMessagingQa(
  artwork: Buffer,
  logo: LogoAsset,
  /**
   * Prefer "auto": pick the quieter bottom corner so the logo does not cover
   * on-graphic words or important detail. Explicit corners still allowed.
   */
  placement: "bottom-left" | "bottom-right" | "auto" = "auto",
  size: number | "small" | "medium" | "large" = 16
): Promise<{ buffer: Buffer; logoApplied: boolean }> {
  try {
    const buffer = await pasteExactLogo(artwork, logo, placement, size)
    return { buffer, logoApplied: true }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    console.error(
      "[graphic-studio/revise] post-QA logo composite failed; keeping unbranded artwork:",
      detail
    )
    return { buffer: artwork, logoApplied: false }
  }
}

export async function reviseSafetyGraphic(opts: {
  currentImageDataUrl: string
  editRequest: string
  approvedHeadline: string
  approvedMessage: string
  agencyLogoUrl?: string | null
  /** Agency Settings logo scale percent (8–24) or legacy preset. */
  logoSize?: number | "small" | "medium" | "large" | null
  replaceWords?: boolean
}): Promise<AiResult<RevisedSafetyGraphic>> {
  const editRequest = opts.editRequest.trim()
  if (editRequest.length < 4) return { ok: false, reason: "empty_input" }

  const currentBuffer = dataUrlToBuffer(opts.currentImageDataUrl)
  if (!currentBuffer) {
    return { ok: false, reason: "empty_input", detail: "Current graphic image is missing." }
  }

  const logo = await loadLogoAsset(opts.agencyLogoUrl)
  const logoSize = normalizeAgencyLogoScale(opts.logoSize)
  const revised = await reviseSafetyGraphicBuffer({
    currentBuffer,
    editRequest,
    approvedHeadline: opts.approvedHeadline,
    approvedMessage: opts.approvedMessage,
    logo,
    replaceWords: opts.replaceWords,
    lockExactLogo: Boolean(logo),
    logoSize,
  })
  if (!revised.ok) return revised

  const inspectionResult = await qaSafetyGraphicInspection({
    artwork: revised.data.buffer,
    approvedHeadline: opts.approvedHeadline,
    approvedMessage: opts.approvedMessage,
    hasLogo: Boolean(logo),
    logoPlacedBySaferU: Boolean(logo),
  })
  if (!inspectionResult.ok) {
    return {
      ok: false,
      reason: "qa_failed",
      detail: inspectionResult.detail || "Revised graphic could not be inspected.",
    }
  }

  const inspection = inspectionResult.data

  if (inspectionUnavailable(inspection)) {
    return {
      ok: false,
      reason: "qa_failed",
      detail:
        inspection.issues.join(" ") ||
        "Quality inspection was unavailable after revision. Graphic was not released as verified.",
    }
  }

  if (!inspectionIsShipable(inspection) && inspectionIsTextOnlyIssue(inspection)) {
    // Possible / unverified wording concern (not confirmed materially wrong): deliver the revised
    // graphic with a prominent warning instead of discarding paid work. Confirmed materially wrong
    // text falls through to the failure path below — the customer keeps their current graphic and
    // is not charged.
    const decision = graphicTextReviewDecision(inspection)
    if (decision.billable) {
      return {
        ok: true,
        data: {
          imageDataUrl: bufferToDataUrl(revised.data.buffer),
          generationModel: revised.data.model,
          qaPassed: false,
          qaIssues: inspection.issues,
          inspectionOutcome: inspection.outcome,
          reviewWarning: decision.warning,
        },
      }
    }
  }

  if (!inspectionIsShipable(inspection)) {
    return {
      ok: false,
      reason: "qa_failed",
      detail:
        inspection.issues.join(" ") ||
        "Revised graphic failed safety/quality inspection.",
    }
  }

  return {
    ok: true,
    data: {
      imageDataUrl: bufferToDataUrl(revised.data.buffer),
      generationModel: revised.data.model,
      qaPassed: true,
      qaIssues: inspection.notes.length ? inspection.notes : [],
      inspectionOutcome: inspection.outcome,
    },
  }
}
