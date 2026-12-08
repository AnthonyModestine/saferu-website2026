import { NextResponse } from "next/server"
import { graphicStudioErrorPayload } from "@/lib/ai-result"
import { requireGraphicStudioAccess } from "@/lib/graphic-studio/api-auth"
import { editAsksForWording } from "@/lib/graphic-studio/customer-wording"
import { reviseSafetyGraphic } from "@/lib/graphic-studio/revise-image"
import { rewriteGraphicCopyForEdit } from "@/lib/graphic-studio/rewrite-copy"
import {
  getGraphicStudioRecord,
  resolveMemberAgencyLogo,
  updateGraphicImage,
} from "@/lib/graphic-studio-store"
import {
  abandonAiTokens,
  reserveAiTokens,
  settleAiTokens,
} from "@/lib/pio-token-gate"
import { TOKEN_ESTIMATES, graphicReviseTokenHold } from "@/lib/openai-usage"
import { recordGraphicQualityEvent } from "@/lib/graphic-studio/quality-metrics"
import { graphicImageIsUsable } from "@/lib/graphic-studio/graphic-billing"
import { normalizeAgencyLogoScale } from "@/lib/agency-logo-size"
import { getStoredAgencySettings } from "@/lib/agency-settings-store"

export const maxDuration = 300

export async function POST(request: Request) {
  const auth = await requireGraphicStudioAccess(request, "pio-graphic-revise", 15, 30)
  if (auth instanceof NextResponse) return auth
  const { session } = auth

  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 })
  }

  const graphicId = String(body.graphicId || "").trim()
  let priorRevisionCount = 0
  let ownedRecord = false
  if (graphicId) {
    const existing = await getGraphicStudioRecord(graphicId)
    if (existing && existing.user_id.toLowerCase() === session.email.toLowerCase()) {
      ownedRecord = true
      priorRevisionCount = existing.revision_count || 0
    }
  }
  // First revise free per owned item. Without an owned record, charge the revise hold
  // so untracked revises cannot stay free forever.
  const reviseHold = ownedRecord
    ? graphicReviseTokenHold(priorRevisionCount)
    : TOKEN_ESTIMATES.graphicStudioRevise

  const reservation = await reserveAiTokens(session.email, reviseHold, {
    feature: "graphic_studio",
    action: "graphic_revise",
  })
  if (!reservation.ok) return reservation.response

  try {
    const imageDataUrl = String(body.imageDataUrl || "").trim()
    const editRequest = String(body.editRequest || body.notes || "").trim()
    let headline = String(body.headline || "").trim()
    let message = String(body.message || "").trim()
    const replaceWords = editAsksForWording(editRequest)
    if (replaceWords) {
      const rewritten = await rewriteGraphicCopyForEdit({ headline, message, editRequest })
      if (!rewritten.ok) {
        await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
        return NextResponse.json(graphicStudioErrorPayload(rewritten.reason, rewritten.detail, "revise"), {
          status: 503,
        })
      }
      headline = rewritten.data.headline
      message = rewritten.data.message
    }

    if (!imageDataUrl.startsWith("data:image/")) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      return NextResponse.json({ error: "Current graphic is required to make an edit." }, { status: 400 })
    }
    // Vercel request body limit ~4.5MB — reject early with a clear message
    if (imageDataUrl.length > 3_800_000) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      return NextResponse.json(
        {
          error:
            "This graphic is too large to edit in one request. Refresh and try the edit again.",
        },
        { status: 413 }
      )
    }
    if (editRequest.length < 4) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      return NextResponse.json(
        { error: "Describe what you want changed (keep it specific)." },
        { status: 400 }
      )
    }

    const agencyLogoUrl = await resolveMemberAgencyLogo(
      session.memberId,
      typeof body.agencyLogoUrl === "string" ? body.agencyLogoUrl : null
    )
    const storedAgency = await getStoredAgencySettings(session.memberId)
    const logoSize = normalizeAgencyLogoScale(
      body.logoScale ?? body.logoSize ?? storedAgency?.logoScale
    )

    const result = await reviseSafetyGraphic({
      currentImageDataUrl: imageDataUrl,
      editRequest,
      approvedHeadline: headline,
      approvedMessage: message,
      agencyLogoUrl,
      logoSize,
      replaceWords,
    })

    if (!result.ok) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      recordGraphicQualityEvent({
        at: new Date().toISOString(),
        result: "failed_generation",
        revision: true,
        failureReason: result.reason,
      })
      return NextResponse.json(graphicStudioErrorPayload(result.reason, result.detail, "revise"), {
        status: 503,
      })
    }

    // Empty-output guard: never charge for a missing / corrupt revised image.
    if (!graphicImageIsUsable(result.data.imageDataUrl)) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      recordGraphicQualityEvent({
        at: new Date().toISOString(),
        result: "failed_generation",
        revision: true,
        failureReason: "empty_image_payload",
      })
      return NextResponse.json(graphicStudioErrorPayload("empty_response"), { status: 503 })
    }

    recordGraphicQualityEvent({
      at: new Date().toISOString(),
      result: "success",
      revision: true,
    })

    const settled = await settleAiTokens(
      session.email,
      reservation.reservationId,
      reservation.reserved,
      // Free first revise: reserved 0 → settle charges 0. Later revises settle actual or hold.
      reservation.reserved > 0 ? result.tokensUsed : 0
    )

    if (graphicId) {
      const existing = await getGraphicStudioRecord(graphicId)
      if (existing && existing.user_id.toLowerCase() === session.email.toLowerCase()) {
        try {
          const { storeGraphicStudioImageFromDataUrl } = await import(
            "@/lib/graphic-studio/store-image"
          )
          const stored = await storeGraphicStudioImageFromDataUrl(
            graphicId,
            result.data.imageDataUrl
          )
          await updateGraphicImage({
            graphicId,
            userEmail: session.email,
            imageUrl: stored.url,
            status: existing.saved_at ? "saved" : "revised",
            revisionCount: (existing.revision_count || 0) + 1,
            generationModel: result.data.generationModel,
            headline,
            message,
            clearFeedback: true,
          })
        } catch (err) {
          console.warn(
            "[api/pio/graphic-studio/revise] Could not update stored image:",
            err instanceof Error ? err.message : err
          )
        }
      }
    }

    return NextResponse.json({
      imageDataUrl: result.data.imageDataUrl,
      generationModel: result.data.generationModel,
      qaPassed: result.data.qaPassed,
      qaIssues: result.data.qaIssues,
      headline,
      message,
      inspectionOutcome: result.data.inspectionOutcome,
      reviewWarning: result.data.reviewWarning || null,
      charged: settled.amount > 0,
      firstReviseFree: priorRevisionCount === 0 && ownedRecord,
    })
  } catch (err) {
    await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
    console.error("[api/pio/graphic-studio/revise]", err)
    return NextResponse.json({ error: "Failed to revise graphic." }, { status: 500 })
  }
}
