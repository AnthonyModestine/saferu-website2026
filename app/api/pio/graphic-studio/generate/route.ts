import { NextResponse } from "next/server"
import { graphicStudioErrorPayload } from "@/lib/ai-result"
import { requireGraphicStudioAccess } from "@/lib/graphic-studio/api-auth"
import { generateSafetyGraphic } from "@/lib/graphic-studio/generate"
import { generateSafetySocialCaption } from "@/lib/graphic-studio/social-caption"
import {
  graphicGenerateSettleTokens,
  graphicImageIsUsable,
} from "@/lib/graphic-studio/graphic-billing"
import { saveGraphicStudioRecord, resolveMemberAgencyLogo } from "@/lib/graphic-studio-store"
import {
  abandonAiTokens,
  reserveAiTokens,
  settleAiTokens,
} from "@/lib/pio-token-gate"
import { TOKEN_ESTIMATES } from "@/lib/openai-usage"
import { getAgencyVoiceBrief } from "@/lib/agency-voice-memory"
import {
  isSafetyAudience,
  isSafetyGraphicStyle,
  isSafetyTipCategory,
  type GraphicStudioSource,
} from "@/lib/pio-graphic-studio-types"
import { recordGraphicQualityEvent } from "@/lib/graphic-studio/quality-metrics"
import { phase3ConfigSnapshot } from "@/lib/ai-config/phase3"
import { normalizeAgencyLogoScale } from "@/lib/agency-logo-size"
import { getStoredAgencySettings } from "@/lib/agency-settings-store"

export const maxDuration = 300

export async function POST(request: Request) {
  const auth = await requireGraphicStudioAccess(request, "pio-graphic-generate", 20, 40)
  if (auth instanceof NextResponse) return auth
  const { session } = auth

  const reservation = await reserveAiTokens(
    session.email,
    TOKEN_ESTIMATES.graphicStudioImage + TOKEN_ESTIMATES.graphicStudioCaption,
    {
      feature: "graphic_studio",
      action: "graphic_generate_image",
      memberId: session.memberId,
    }
  )
  if (!reservation.ok) return reservation.response

  const started = Date.now()
  try {
    const body = await request.json()
    const category = String(body.category || "Other / Custom").trim()
    const topic = String(body.topic || body.residentNeed || "").trim()
    const audience = String(body.audience || "General Community").trim()
    const style = String(body.style || "Let SaferU Decide").trim()
    const headline = String(body.headline || "").trim()
    const message = String(body.message || body.body || "").trim()
    const visualConcept = String(body.visualConcept || "").trim()
    const visualNotes = String(body.visualNotes || body.visualRequest || "").trim()
    const importantVisualDetails = Array.isArray(body.importantVisualDetails)
      ? body.importantVisualDetails.map((v: unknown) => String(v || "").trim()).filter(Boolean)
      : []
    const messageFormatRaw = String(body.messageFormat || "paragraph").trim().toLowerCase()
    const messageFormat =
      message.includes("•") || /^[-*]\s/m.test(message)
        ? "bullets"
        : messageFormatRaw === "callout" || messageFormatRaw === "bullets"
          ? messageFormatRaw
          : "paragraph"
    const agencyName = String(body.agencyName || "").trim()

    const agencyLogoUrl = await resolveMemberAgencyLogo(
      session.memberId,
      typeof body.agencyLogoUrl === "string" ? body.agencyLogoUrl : null
    )
    const storedAgency = await getStoredAgencySettings(session.memberId)
    const logoSize = normalizeAgencyLogoScale(
      body.logoScale ?? body.logoSize ?? storedAgency?.logoScale
    )

    if (category && !isSafetyTipCategory(category)) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      return NextResponse.json({ error: "Invalid safety category." }, { status: 400 })
    }
    if ((audience && !isSafetyAudience(audience)) || (style && !isSafetyGraphicStyle(style))) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      return NextResponse.json({ error: "Invalid audience or style." }, { status: 400 })
    }
    if (!headline || !message) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      return NextResponse.json(
        { error: "Approve a headline and message before generating." },
        { status: 400 }
      )
    }
    if (!visualConcept) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      return NextResponse.json({ error: "Visual concept is required." }, { status: 400 })
    }

    let creativeStrategy = null
    if (body.creativeStrategy && typeof body.creativeStrategy === "object") {
      const { creativeStrategySchema } = await import("@/lib/ai-intelligence/creative-strategy")
      const parsed = creativeStrategySchema.safeParse(body.creativeStrategy)
      if (parsed.success) creativeStrategy = parsed.data
    }

    const result = await generateSafetyGraphic({
      approvedHeadline: headline,
      approvedMessage: message,
      messageFormat,
      visualConcept,
      importantVisualDetails,
      visualNotes,
      style,
      agencyLogoUrl,
      logoSize,
      topic,
      audience,
      creativeStrategy,
    })

    if (!result.ok) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      const snap = phase3ConfigSnapshot()
      recordGraphicQualityEvent({
        at: new Date().toISOString(),
        result: result.reason === "qa_failed" ? "failed_qa" : "failed_generation",
        latencyMs: Date.now() - started,
        failureReason: result.reason,
        promptVersion: String(snap.promptVersion || ""),
        imageVariant: String(snap.imageVariant || "autonomy"),
        hadLogo: Boolean(agencyLogoUrl),
      })
      return NextResponse.json(graphicStudioErrorPayload(result.reason, result.detail, "generate"), {
        status: 503,
      })
    }

    // Empty-output guard: never charge for a missing / corrupt image payload.
    if (!graphicImageIsUsable(result.data.imageDataUrl)) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      recordGraphicQualityEvent({
        at: new Date().toISOString(),
        result: "failed_generation",
        latencyMs: Date.now() - started,
        failureReason: "empty_image_payload",
      })
      return NextResponse.json(graphicStudioErrorPayload("empty_response"), { status: 503 })
    }

    // Delivered-for-review graphic with confirmed materially wrong approved text:
    // return it (so the customer can edit it) but never charge — same abandon policy as empty output.
    const billable = result.data.billable !== false
    const reviewWarning = result.data.reviewWarning || null

    let caption = ""
    if (billable) {
      const voiceBrief = await getAgencyVoiceBrief(session.memberId)
      const captionResult = await generateSafetySocialCaption({
        topic,
        headline,
        message,
        agencyName,
        agencyVoiceBrief: voiceBrief || undefined,
      })
      caption = captionResult.ok ? captionResult.data : ""

      // Image generation reports no token usage, so bill the fixed image estimate
      // (previously only the caption's usage was billed whenever the caption succeeded).
      await settleAiTokens(
        session.email,
        reservation.reservationId,
        reservation.reserved,
        graphicGenerateSettleTokens({
          imageTokensUsed: result.tokensUsed,
          imageEstimate: TOKEN_ESTIMATES.graphicStudioImage,
          captionOk: captionResult.ok,
          captionTokensUsed: captionResult.ok ? captionResult.tokensUsed : undefined,
          captionEstimate: TOKEN_ESTIMATES.graphicStudioCaption,
        })
      )
    } else {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
    }

    const logoApplied = Boolean(result.data.logoApplied)
    const logoHeldForMessaging = Boolean(result.data.logoHeldForMessaging)
    const logoWarning = !agencyLogoUrl
      ? "This graphic was created without an agency logo. Add your logo in Agency Settings so future graphics include your branding."
      : logoHeldForMessaging && !logoApplied
        ? "SaferU held your agency logo because the on-graphic wording still needs a fix. Edit the text or generate again — the logo is pasted only after messaging checks out."
        : !logoApplied
          ? "Your agency logo could not be applied to this graphic. Check your logo file in Agency Settings, then try again or edit this graphic."
          : null

    const graphicId = crypto.randomUUID()
    const sources = (Array.isArray(body.sourceRecords) ? body.sourceRecords : []) as GraphicStudioSource[]

    let imageUrl: string | null = null
    try {
      const { storeGraphicStudioImageFromDataUrl } = await import(
        "@/lib/graphic-studio/store-image"
      )
      const stored = await storeGraphicStudioImageFromDataUrl(graphicId, result.data.imageDataUrl)
      imageUrl = stored.url
    } catch (err) {
      console.warn(
        "[api/pio/graphic-studio/generate] Could not persist image for admin review:",
        err instanceof Error ? err.message : err
      )
    }

    await saveGraphicStudioRecord({
      graphic_id: graphicId,
      agency_id: agencyName || session.email,
      user_id: session.email,
      graphic_type: "safety",
      category,
      audience,
      original_user_request: topic,
      approved_headline: headline,
      approved_supporting_line: "",
      approved_body_copy: message,
      approved_emergency_message: "",
      visual_style: style,
      research_json: {
        visual_concept: visualConcept,
        important_visual_details: importantVisualDetails,
        social_caption: caption || undefined,
        creative_strategy: creativeStrategy || undefined,
        review_warning: reviewWarning || undefined,
        charged: billable,
      },
      source_records: sources,
      image_prompt: result.data.promptUsed || [headline, message].join(" — "),
      agency_logo_used: logoApplied,
      generation_model: result.data.generationModel,
      generated_at: new Date().toISOString(),
      revision_count: 0,
      status: "generated",
      image_url: imageUrl,
      social_caption: caption || "",
      feedback: null,
    })

    const snap = phase3ConfigSnapshot()
    recordGraphicQualityEvent({
      at: new Date().toISOString(),
      result: "success",
      firstAttemptQaPass:
        result.data.qaPassed && !(result.data.correctionsAttempted && result.data.correctionsAttempted > 0),
      correctionsAttempted: result.data.correctionsAttempted || 0,
      latencyMs: Date.now() - started,
      promptVersion: String(snap.promptVersion || ""),
      imageVariant: String(snap.imageVariant || "autonomy"),
      hadLogo: Boolean(agencyLogoUrl),
    })

    return NextResponse.json({
      imageDataUrl: result.data.imageDataUrl,
      generationModel: result.data.generationModel,
      graphicId,
      qaPassed: result.data.qaPassed,
      caption,
      logoApplied,
      logoWarning,
      reviewWarning,
      charged: billable,
    })
  } catch (err) {
    await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
    recordGraphicQualityEvent({
      at: new Date().toISOString(),
      result: "abandoned",
      latencyMs: Date.now() - started,
      failureReason: "unhandled_exception",
    })
    console.error("[api/pio/graphic-studio/generate]", err)
    return NextResponse.json({ error: "Failed to generate graphic." }, { status: 500 })
  }
}
