import { NextResponse } from "next/server"
import { graphicStudioErrorPayload } from "@/lib/ai-result"
import { requireGraphicStudioAccess } from "@/lib/graphic-studio/api-auth"
import { rewriteGraphicCopyForEdit } from "@/lib/graphic-studio/rewrite-copy"
import { abandonAiTokens, reserveAiTokens, settleAiTokens } from "@/lib/pio-token-gate"
import { TOKEN_ESTIMATES } from "@/lib/openai-usage"

export const maxDuration = 60

export async function POST(request: Request) {
  const auth = await requireGraphicStudioAccess(request, "pio-graphic-adjust-copy", 30, 60)
  if (auth instanceof NextResponse) return auth
  const { session } = auth

  const reservation = await reserveAiTokens(session.email, TOKEN_ESTIMATES.graphicStudioCaption, {
    feature: "graphic_studio",
    action: "graphic_adjust_copy",
  })
  if (!reservation.ok) return reservation.response

  try {
    const body = await request.json()
    const headline = String(body.headline || "").trim()
    const message = String(body.message || "").trim()
    const editRequest = String(body.editRequest || body.notes || "").trim()

    if (!headline || !message || editRequest.length < 4) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      return NextResponse.json(
        { error: "Type what you want changed, then apply it." },
        { status: 400 }
      )
    }

    const rewritten = await rewriteGraphicCopyForEdit({ headline, message, editRequest })
    if (!rewritten.ok) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      return NextResponse.json(graphicStudioErrorPayload(rewritten.reason, rewritten.detail), {
        status: 503,
      })
    }

    await settleAiTokens(
      session.email,
      reservation.reservationId,
      reservation.reserved,
      reservation.reserved
    )

    return NextResponse.json({
      headline: rewritten.data.headline,
      message: rewritten.data.message,
    })
  } catch (err) {
    await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
    console.error("[api/pio/graphic-studio/adjust-copy]", err)
    return NextResponse.json({ error: "Could not update the message." }, { status: 500 })
  }
}
