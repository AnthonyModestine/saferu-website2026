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
    investigationOngoing: raw.investigationOngoing ?? true,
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
