/**
 * Generate video / public-assistance request text using OpenAI.
 */

import type { AiResult } from "./ai-result"
import { ASSISTANCE_DRAFT_PROMPT } from "./pio-prompts"
import {
  ASSISTANCE_RESPONSE_FORMAT,
  assistanceDraftSchema,
  type AssistanceDraft,
} from "./pio-structured-schemas"
import { runPioStructuredCall } from "./pio-structured-call"
import {
  buildCall3UserPayloadFromPressRelease,
  normalizePressReleasePayload,
  type PressReleasePayload,
} from "./pio-normalized-facts"
import { resolveTipLineAnonymity } from "./pio-claim-grounding"
import { resolveInvestigationOngoing } from "./pio-copy-guards"

export async function generateStructuredCommunityRequest(
  userPayload: Record<string, unknown>
): Promise<AiResult<AssistanceDraft>> {
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) {
    console.error("[community-request-ai] OPENAI_API_KEY is not set")
    return { ok: false, reason: "missing_api_key" }
  }

  try {
    const { default: OpenAI } = await import("openai")
    const openai = new OpenAI({ apiKey })

    return runPioStructuredCall(
      openai,
      ASSISTANCE_DRAFT_PROMPT,
      userPayload,
      ASSISTANCE_RESPONSE_FORMAT,
      assistanceDraftSchema,
      1600,
      0.1
    )
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    console.error("[community-request-ai] OpenAI error:", detail)
    return { ok: false, reason: "openai_error", detail }
  }
}

export function renderAssistanceRequest(draft: AssistanceDraft): string {
  return [draft.headline, ...draft.paragraphs, draft.safetyLine]
    .map((value) => value.trim())
    .filter(Boolean)
    .join("\n\n")
}

/**
 * The quality gate occasionally returns only the safety line (e.g. "For emergencies, please
 * call 911.") in `assistanceRequest` and moves the real request into the press-release body
 * fields, which are not selected for a community/video request. Prefer the Call 3 draft when
 * the gate version is empty or clearly incomplete so customers never receive a bare 911 line.
 */
export function reconcileAssistanceRequest(gateText: string, draftRendered: string): string {
  const gate = (gateText || "").trim()
  const draft = (draftRendered || "").trim()
  if (!gate) return draft
  if (!draft) return gate
  if (gate.length < draft.length * 0.5) return draft
  return gate
}

const SAFETY_OR_TIP_LINE =
  /^(?:for (?:an )?emergenc(?:y|ies)|in (?:an|case of) emergency|if (?:this is|there is) an emergency|(?:anonymous )?tip line\s*:)/i

/**
 * A community request is only usable (billable) when it contains substantive request text,
 * not just a generic 911 safety line and/or a tip-line label.
 */
export function assistanceRequestIsSubstantive(text: string | null | undefined, minChars = 40): boolean {
  const substantive = String(text ?? "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line && !SAFETY_OR_TIP_LINE.test(line))
    .join(" ")
  return substantive.length >= minChars
}

/** Deterministically restore a supplied tip line if the model omitted it. */
export function ensureTipLineInRenderedRequest(
  rendered: string,
  tipLine?: string | null,
  tipLineIsAnonymous?: boolean | null
): string {
  const tip = (tipLine || "").trim()
  if (!tip) return rendered
  if (rendered.includes(tip)) return rendered
  const anonymity = resolveTipLineAnonymity({ tipLine: tip, tipLineIsAnonymous })
  const label =
    anonymity === "anonymous" ? `Anonymous tip line: ${tip}` : `Tip line: ${tip}`
  return `${rendered.trim()}\n\n${label}`
}

/**
 * Deterministic community request used when the model (or quality gate) returns nothing but a
 * 911 safety line. Built only from supplied fields; routes the public to the tip line /
 * detective contact / online tips — the media contact only when nothing else was supplied.
 */
export function buildFallbackCommunityRequest(payload: PressReleasePayload): string {
  const agency = payload.agencyName?.trim() || "The agency"
  const type = (payload.incidentType || "").replace(/[_-]+/g, " ").trim().toLowerCase()
  const subject = type ? `this ${type}` : "this incident"
  const location = payload.location?.trim()
  const wantsVideo = Boolean(payload.footageTimeframe?.trim() || payload.whatToLookFor?.trim())

  const headline = type
    ? `Request for Information: ${type.replace(/\b\w/g, (c) => c.toUpperCase())}`
    : "Request for Information"
  const paragraphs = [
    `${agency} is asking anyone with information${wantsVideo ? " or video" : ""} related to ${subject}${
      location ? ` near ${location}` : ""
    } to come forward.`,
  ]
  if (payload.footageTimeframe?.trim()) {
    paragraphs.push(`Timeframe of interest: ${payload.footageTimeframe.trim()}.`)
  }
  if (payload.whatToLookFor?.trim()) {
    paragraphs.push(`What to look for: ${payload.whatToLookFor.trim()}.`)
  }

  const tip = payload.tipLine?.trim()
  const detective = payload.detectiveContact?.trim()
  const online = payload.onlineTipsUrl?.trim()
  const anonymity = resolveTipLineAnonymity({ tipLine: tip, tipLineIsAnonymous: payload.tipLineIsAnonymous })
  const routes: string[] = []
  if (tip) routes.push(anonymity === "anonymous" ? `Anonymous tip line: ${tip}` : `Tip line: ${tip}`)
  if (detective) routes.push(`Detective contact: ${detective}`)
  if (online) routes.push(`Online tips: ${online}`)
  if (!routes.length && payload.contactPhone?.trim()) {
    routes.push(
      `Contact: ${[payload.contactName?.trim(), payload.contactPhone.trim()].filter(Boolean).join(", ")}`
    )
  }
  if (routes.length) paragraphs.push(routes.join("\n"))

  return renderAssistanceRequest({
    status: "ready",
    headline,
    paragraphs,
    safetyLine: "For emergencies, please call 911.",
    usedFactIds: [],
    detailsToVerify: [],
    humanReviewReason: "",
  })
}

/**
 * Final community-request text: prefer the gate/draft reconciliation, but never ship a
 * 911-only / tip-label-only request — build the deterministic fallback instead — and always
 * carry the supplied tip line.
 */
export function finalizeCommunityRequest(
  gateText: string,
  draftRendered: string,
  payload: PressReleasePayload
): { text: string; usedFallback: boolean } {
  let text = reconcileAssistanceRequest(gateText, draftRendered)
  let usedFallback = false
  if (!assistanceRequestIsSubstantive(text)) {
    text = buildFallbackCommunityRequest(payload)
    usedFallback = true
  }
  return {
    text: ensureTipLineInRenderedRequest(text, payload.tipLine, payload.tipLineIsAnonymous),
    usedFallback,
  }
}

function coerceCommunityPayload(raw: Record<string, unknown>): PressReleasePayload {
  // Live/eval callers sometimes send timeframe instead of footageTimeframe.
  const timeframe = raw.footageTimeframe ?? raw.timeframe
  return normalizePressReleasePayload({
    ...raw,
    footageTimeframe: timeframe,
    requestFootage:
      raw.requestFootage === undefined && raw.videoRequest === undefined
        ? true
        : raw.requestFootage ?? raw.videoRequest,
    // Unspecified: ongoing only for incident types that are actually investigated.
    investigationOngoing: resolveInvestigationOngoing(raw.investigationOngoing, String(raw.incidentType ?? "")),
    persons: raw.persons ?? [],
    arrests: raw.arrests ?? [],
    entryType: raw.entryType ?? "none",
    contactName: raw.contactName ?? "",
    contactPhone: raw.contactPhone ?? "",
    contactEmail: raw.contactEmail ?? "",
  })
}

export async function generateCommunityRequestWithAI(
  userPayload: Record<string, unknown>
): Promise<AiResult<string>> {
  const payload = coerceCommunityPayload(userPayload)
  const call3 = buildCall3UserPayloadFromPressRelease(payload)
  const result = await generateStructuredCommunityRequest({
    ...call3,
    requested: true,
    instruction:
      "Draft a public-assistance, witness, or video request only from supported facts. Include every supplied submission method.",
  })
  if (!result.ok) return result
  if (result.data.status === "needs_human_review") {
    return { ok: false, reason: "invalid_json", detail: result.data.humanReviewReason }
  }
  const rendered = ensureTipLineInRenderedRequest(
    renderAssistanceRequest(result.data),
    payload.tipLine,
    payload.tipLineIsAnonymous
  )
  return { ok: true, data: rendered }
}
