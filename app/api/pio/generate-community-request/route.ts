import { NextResponse } from "next/server"
import { generateMultiOutput } from "@/lib/multi-output-ai"
import { normalizePressReleasePayload } from "@/lib/pio-normalized-facts"
import { getMemberSession } from "@/lib/member-session"
import { getIsPaidByEmail } from "@/lib/member-access"
import { requireEmailVerified } from "@/lib/email-verification"
import { isOnActiveTrial } from "@/lib/pio-trial"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"
import { aiErrorPayload } from "@/lib/ai-result"
import { validateVideoRequestInput } from "@/lib/pio-generate-validation"
import { logVideoRequestSession } from "@/lib/pio-session-helper"
import { resolveMemberDepartment } from "@/lib/member-profile"
import { resolveInvestigationOngoing } from "@/lib/pio-copy-guards"
import {
  abandonAiTokens,
  reserveAiTokens,
  settleAiTokens,
} from "@/lib/pio-token-gate"
import { TOKEN_ESTIMATES } from "@/lib/openai-usage"
import { getAgencyVoiceBrief } from "@/lib/agency-voice-memory"
import {
  communityRequestHasUsableContent,
  noUsableDraftMessage,
} from "@/lib/pio-usable-output"

const MAX = 1000

function cap(val: unknown, max = MAX): string {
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

  if (!checkRateLimit(`pio-cr:${session.email}`, 30, 60 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many requests. Please slow down." }, { status: 429 })
  }

  const ip = getClientIp(request)
  if (!checkRateLimit(`pio-cr-ip:${ip}`, 60, 60 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many requests." }, { status: 429 })
  }

  const reservation = await reserveAiTokens(session.email, TOKEN_ESTIMATES.communityRequest, {
    feature: "press_center",
    action: "community_request_generate",
  })
  if (!reservation.ok) return reservation.response

  try {
    const body = await request.json()

    const validationError = validateVideoRequestInput({
      incidentType: body.incidentType,
      otherIncidentType: body.otherIncidentType,
      description: body.description,
      whatToLookFor: body.whatToLookFor,
      footageTimeframe: body.footageTimeframe,
      address: body.address,
    })
    if (validationError) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      return NextResponse.json({ error: validationError }, { status: 400 })
    }

    const rawType = cap(body.incidentType, 100)
    const resolvedType =
      rawType === "other" ? cap(body.otherIncidentType, 100) || "other" : rawType

    const userPayload = normalizePressReleasePayload({
      agencyName: cap(body.agencyName, 100),
      incidentType: resolvedType,
      location: body.address != null ? cap(body.address, 200) : undefined,
      incidentDate: body.incidentDate != null ? cap(body.incidentDate, 20) : undefined,
      incidentSummary: body.description != null ? cap(body.description, 4500) : undefined,
      investigationOngoing: resolveInvestigationOngoing(body.investigationOngoing, resolvedType),
      persons: [],
      arrests: [],
      entryType: "none",
      contactName: "",
      contactPhone: "",
      contactEmail: "",
      requestFootage: true,
      footageTimeframe: body.footageTimeframe != null ? cap(body.footageTimeframe, 200) : undefined,
      whatToLookFor: body.whatToLookFor != null ? cap(body.whatToLookFor, 500) : undefined,
      detectiveContact: body.contactDetails != null ? cap(body.contactDetails, 200) : undefined,
      caseNumber: body.caseNumber != null ? cap(body.caseNumber, 50) : undefined,
      tipLine: body.tipLine != null ? cap(body.tipLine, 100) : undefined,
      tipLineIsAnonymous:
        body.tipLineIsAnonymous === true
          ? true
          : body.tipLineIsAnonymous === false
            ? false
            : undefined,
    })

    const voiceBrief = await getAgencyVoiceBrief(session.memberId)
    const result = await generateMultiOutput(
      userPayload,
      {
        pressRelease: false,
        facebook: false,
        twitter: false,
        talkingPoints: false,
        videoRequest: true,
      },
      null,
      voiceBrief || undefined
    )
    if (!result.ok) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      console.error("[generate-community-request] AI failed:", result.reason, result.detail ?? "")
      return NextResponse.json(aiErrorPayload(result.reason, result.detail), { status: 503 })
    }

    // Same policy as generate-all: never charge for an empty / withheld request.
    if (!communityRequestHasUsableContent(result.data)) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      console.warn("[generate-community-request] no usable content; tokens released")
      return NextResponse.json(
        {
          error: noUsableDraftMessage([result.data.humanReviewReason, ...result.data.detailsToVerify]),
          code: "NO_USABLE_DRAFT",
          detailsToVerify: result.data.detailsToVerify,
          humanReviewReason: result.data.humanReviewReason,
        },
        { status: 422 }
      )
    }

    await settleAiTokens(
      session.email,
      reservation.reservationId,
      reservation.reserved,
      result.tokensUsed
    )

    const { departmentType, departmentOther } = await resolveMemberDepartment(session.email, {
      departmentType: typeof body.departmentType === "string" ? body.departmentType : body.agencyType,
      departmentOther: body.departmentOther,
    })

    const sessionId = await logVideoRequestSession({
      memberSession: session,
      stripePaid,
      trialActive,
      agencyName: cap(body.agencyName, 100) || undefined,
      departmentType,
      departmentOther,
      incidentType: resolvedType,
    })

    return NextResponse.json({
      content: result.data.communityRequest || "",
      ...result.data,
      sessionId,
    })
  } catch (e) {
    await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
    console.error("Generate video request error:", e)
    return NextResponse.json({ error: "Failed to generate video request." }, { status: 500 })
  }
}
