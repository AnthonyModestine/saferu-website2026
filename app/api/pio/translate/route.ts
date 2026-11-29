import { NextResponse } from "next/server"
import { translateToAmericanSpanish } from "@/lib/pio-translate-ai"
import { getMemberSession } from "@/lib/member-session"
import { getIsPaidByEmail } from "@/lib/member-access"
import { requireEmailVerified } from "@/lib/email-verification"
import { isOnActiveTrial } from "@/lib/pio-trial"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"
import { aiErrorPayload } from "@/lib/ai-result"
import { recordGenerationAction, generationSessionBelongsToMember } from "@/lib/pio-analytics"
import {
  abandonAiTokens,
  reserveAiTokens,
  settleAiTokens,
} from "@/lib/pio-token-gate"
import { TOKEN_ESTIMATES } from "@/lib/openai-usage"
import { noUsableDraftMessage, textHasUsableContent } from "@/lib/pio-usable-output"

const MAX_TEXT = 5000

function cap(val: unknown, max = MAX_TEXT): string {
  return String(val ?? "").trim().slice(0, max)
}

export async function POST(request: Request) {
  const session = await getMemberSession()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const unverified = await requireEmailVerified(session.email)
  if (unverified) return unverified

  const [stripePaid, trialActive] = await Promise.all([
    getIsPaidByEmail(session.email),
    isOnActiveTrial(session.email),
  ])
  if (!stripePaid && !trialActive) {
    return NextResponse.json({ error: "Press Center subscription required" }, { status: 403 })
  }

  if (!checkRateLimit(`pio-tr:${session.email}`, 60, 60 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many requests. Please slow down." }, { status: 429 })
  }

  const ip = getClientIp(request)
  if (!checkRateLimit(`pio-tr-ip:${ip}`, 120, 60 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many requests." }, { status: 429 })
  }

  const reservation = await reserveAiTokens(session.email, TOKEN_ESTIMATES.translate, {
    feature: "translate",
    action: "translate_copy",
  })
  if (!reservation.ok) return reservation.response

  try {
    const body = await request.json()
    const text = cap(body.text)
    if (String(body.text ?? "").trim().length > MAX_TEXT) {
      // Never silently translate a clipped message as if it were complete.
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      return NextResponse.json(
        {
          error: `This message is too long to translate in one pass (limit ${MAX_TEXT.toLocaleString()} characters). Shorten it or translate it in sections.`,
          code: "TEXT_TOO_LONG",
        },
        { status: 400 }
      )
    }
    if (!text) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      return NextResponse.json(
        { error: "Nothing to translate. Generate a message first." },
        { status: 400 }
      )
    }

    const result = await translateToAmericanSpanish(text, {
      contentType: body.contentType === "event" ? "event" : "general",
    })
    if (!result.ok) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      console.error("[translate] AI failed:", result.reason, result.detail ?? "")
      return NextResponse.json(aiErrorPayload(result.reason, result.detail), { status: 503 })
    }

    if (!textHasUsableContent(result.data)) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      return NextResponse.json(
        { error: noUsableDraftMessage([]), code: "NO_USABLE_DRAFT" },
        { status: 422 }
      )
    }

    const settled = await settleAiTokens(
      session.email,
      reservation.reservationId,
      reservation.reserved,
      null
    )

    const generationSessionId = body.generationSessionId
      ? String(body.generationSessionId).trim()
      : ""
    if (generationSessionId) {
      const owned = await generationSessionBelongsToMember(
        generationSessionId,
        session.memberId,
        session.email
      )
      if (owned) {
        await recordGenerationAction(generationSessionId, "spanish_generated")
      }
    }

    return NextResponse.json({ translation: result.data, tokensUsed: settled.amount })
  } catch (e) {
    await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
    console.error("Translate error:", e)
    return NextResponse.json({ error: "Failed to translate." }, { status: 500 })
  }
}
