import { NextResponse } from "next/server"
import {
  generateMultiOutput,
  multiOutputHasUsableContent,
  parseMultiOutputSelection,
  selectionHasAny,
  type MultiOutputRevision,
  type MultiOutputSelection,
} from "@/lib/multi-output-ai"
import { getMemberSession } from "@/lib/member-session"
import { getIsPaidByEmail } from "@/lib/member-access"
import { requireEmailVerified } from "@/lib/email-verification"
import { isOnActiveTrial } from "@/lib/pio-trial"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"
import { aiErrorPayload } from "@/lib/ai-result"
import { validatePressReleaseInput } from "@/lib/pio-generate-validation"
import { logPressReleaseSessions } from "@/lib/pio-session-helper"
import { resolveMemberDepartment } from "@/lib/member-profile"
import { normalizePressReleasePayload } from "@/lib/pio-normalized-facts"
import {
  abandonAiTokens,
  reserveAiTokens,
  settleAiTokens,
} from "@/lib/pio-token-gate"
import { TOKEN_ESTIMATES } from "@/lib/openai-usage"
import { getAgencyVoiceBrief, recordVoiceSignal } from "@/lib/agency-voice-memory"

const MAX = 1000 // max chars for free-text fields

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

  // Rate limit: 30 generation requests per hour per user
  if (!checkRateLimit(`pio-all:${session.email}`, 30, 60 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many requests. Please slow down." }, { status: 429 })
  }

  // Rate limit by IP as secondary check
  const ip = getClientIp(request)
  if (!checkRateLimit(`pio-all-ip:${ip}`, 60, 60 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many requests." }, { status: 429 })
  }

  let reservation
  try {
    reservation = await reserveAiTokens(session.email, TOKEN_ESTIMATES.generateAll, {
      feature: "press_center",
      action: "generate_all_package",
      description: "Press Center package (generate all)",
    })
  } catch (e) {
    console.error("[generate-all] token status error:", e)
    return NextResponse.json(
      { error: "Could not verify AI token allowance. Check database connection.", code: "quota_error" },
      { status: 500 }
    )
  }
  if (!reservation.ok) return reservation.response

  try {
    const body = await request.json()
    const nestedFacts =
      body.facts && typeof body.facts === "object" ? body.facts as Record<string, unknown> : {}
    const validationError = validatePressReleaseInput({
      incidentType: body.incidentType ?? nestedFacts.incidentType ?? nestedFacts.incident_type,
      incidentSummary: body.incidentSummary ?? nestedFacts.incidentSummary ?? nestedFacts.incident_summary,
      otherIncidentType: body.otherIncidentType,
    })
    if (validationError) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      return NextResponse.json({ error: validationError }, { status: 400 })
    }

    const rawType = cap(body.incidentType ?? nestedFacts.incidentType ?? nestedFacts.incident_type, 100)
    const resolvedType =
      rawType === "other" ? cap(body.otherIncidentType, 100) || "other" : rawType

    const payload = normalizePressReleasePayload({
      ...body,
      incidentType: resolvedType,
    })

    const parsedSelection = parseMultiOutputSelection(body.outputs)
    // If client doesn't send outputs, keep legacy "generate everything" behavior
    const selection: MultiOutputSelection = parsedSelection ?? {
      pressRelease: true,
      facebook: true,
      twitter: true,
      talkingPoints: true,
      videoRequest:
        payload.investigationOngoing ||
        payload.requestFootage ||
        Boolean(payload.footageTimeframe?.trim() || payload.whatToLookFor?.trim()),
    }
    if (!selectionHasAny(selection)) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      return NextResponse.json(
        { error: "Select at least one message type to generate." },
        { status: 400 }
      )
    }

    const revisionDirection = cap(body.revisionDirection, 1000)
    const previous = body.previousDrafts
    const revision: MultiOutputRevision | null = revisionDirection
      ? {
          direction: revisionDirection,
          previousDrafts:
            previous && typeof previous === "object"
              ? {
                  pressRelease: cap((previous as Record<string, unknown>).pressRelease, 8000) || undefined,
                  facebook: cap((previous as Record<string, unknown>).facebook, 2000) || undefined,
                  twitter: cap((previous as Record<string, unknown>).twitter, 500) || undefined,
                  talkingPoints:
                    cap((previous as Record<string, unknown>).talkingPoints, 4000) || undefined,
                  communityRequest:
                    cap((previous as Record<string, unknown>).communityRequest, 4000) || undefined,
                }
              : undefined,
        }
      : null

    if (revisionDirection) {
      void recordVoiceSignal({
        memberId: session.memberId,
        kind: "revision_direction",
        detail: revisionDirection,
        meta: "press_release",
      })
    }

    const voiceBrief = await getAgencyVoiceBrief(session.memberId)
    const result = await generateMultiOutput(payload, selection, revision, voiceBrief || undefined)
    if (!result.ok) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      console.error("[generate-all] AI failed:", result.reason, result.detail ?? "")
      return NextResponse.json(aiErrorPayload(result.reason, result.detail), { status: 503 })
    }

    // Hard-block / empty package: do not charge when no usable customer-facing draft was delivered.
    // Drafts returned with non-blocking review notes are billable product value.
    const usable = multiOutputHasUsableContent(result.data)
    if (!usable) {
      await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
      return NextResponse.json({
        ...result.data,
        tokensCharged: 0,
        tokensRefunded: true,
      })
    }

    await settleAiTokens(
      session.email,
      reservation.reservationId,
      reservation.reserved,
      result.tokensUsed
    )

    const includeVideoRequest = Boolean(selection.videoRequest && result.data.communityRequest)

    // Tokens are already settled. Analytics/session bookkeeping must never turn a charged,
    // successful generation into a 500 (customer would pay and receive no draft).
    let sessionIds: Awaited<ReturnType<typeof logPressReleaseSessions>> | undefined
    try {
      const { departmentType, departmentOther } = await resolveMemberDepartment(session.email, {
        departmentType: typeof body.departmentType === "string" ? body.departmentType : body.agencyType,
        departmentOther: body.departmentOther,
      })

      sessionIds = await logPressReleaseSessions({
        memberSession: session,
        stripePaid,
        trialActive,
        agencyName: payload.agencyName || undefined,
        departmentType,
        departmentOther,
        incidentType: resolvedType,
        investigationOngoing: payload.investigationOngoing,
        includeVideoRequest,
      })
    } catch (logErr) {
      console.error("[generate-all] post-settle session logging failed (draft still returned):", logErr)
    }

    return NextResponse.json({ ...result.data, sessionIds })
  } catch (e) {
    await abandonAiTokens(session.email, reservation.reservationId, reservation.reserved)
    console.error("Generate all outputs error:", e)
    return NextResponse.json({ error: "Failed to generate outputs." }, { status: 500 })
  }
}
