import type { AiResult } from "./ai-result"
import { INCIDENT_MAX, INCIDENT_MIN } from "./press-release-length"
import {
  buildCall1UserPayload,
  buildCall3UserPayloadFromPressRelease,
  formatTalkingPointsForDisplay,
  type PressReleasePayload,
} from "./pio-normalized-facts"
import {
  generateStructuredPressReleaseDraft,
  renderStructuredPressRelease,
} from "./press-release-ai"
import {
  assistanceRequestIsSubstantive,
  ensureTipLineInRenderedRequest,
  finalizeCommunityRequest,
  generateStructuredCommunityRequest,
  renderAssistanceRequest,
} from "./community-request-ai"
import {
  dropOrphanedLineReferences,
  ensureTipLineInSocialPost,
  fitXPost,
  isNonInvestigativeIncidentType,
  preferTipContactInPublicCopy,
  primaryTipRoute,
  stripInventedGender,
  stripInventedInvestigation,
  stripInventedCircumstances,
  stripInventedResolution,
  suppliedTextMentionsGender,
} from "./pio-copy-guards"
import { X_SHORTENED_REVIEW_NOTE } from "./x-post-limit"
import { sanitizeReviewNotes } from "./review-notes"
import {
  findUnauthorizedClaims,
  groundingFactsFromPayload,
  neutralizeUnauthorizedClaims,
} from "./pio-claim-grounding"
import {
  PIO_QUALITY_GATE_PROMPT,
  SUPPLEMENTARY_DRAFT_PROMPT,
  pressEditorialIntelligenceAddendum,
  pressWritingIntelligenceAddendum,
} from "./pio-prompts"
import {
  QUALITY_GATE_RESPONSE_FORMAT,
  SUPPLEMENTARY_RESPONSE_FORMAT,
  qualityGateSchema,
  supplementaryDraftSchema,
  type AssistanceDraft,
  type PressReleaseDraft,
  type QualityGateResult,
  type SupplementaryDraft,
} from "./pio-structured-schemas"
import { experimentalPressDraftModel } from "./ai-config/phase2"
import { runPioStructuredCall } from "./pio-structured-call"
import {
  formatReleaseDateDisplay,
  guardInventedIncidentDate,
  humanizeIsoDates,
  parseDateDisplayToIso,
  resolveReleaseDate,
} from "./press-release-dates"

export interface MultiOutputResult {
  pressRelease: string
  facebook: string
  twitter: string
  talkingPoints: string
  communityRequest: string | null
  headline: string
  body: string[]
  mediaContact: PressReleaseDraft["mediaContact"]
  detailsToVerify: string[]
  humanReviewReason: string
  qualityStatus: "approved" | "approved_with_revisions" | "needs_human_review"
  statusLabel:
    | "SaferU reviewed"
    | "Needs confirmation"
    | "Ready for agency review"
    | "Draft ready — review notes"
  revisionsMade: string[]
}

export type MultiOutputSelection = {
  pressRelease: boolean
  facebook: boolean
  twitter: boolean
  talkingPoints: boolean
  videoRequest: boolean
}

/** True when at least one customer-facing draft field has content (billable success). */
export function multiOutputHasUsableContent(data: MultiOutputResult): boolean {
  return Boolean(
    data.pressRelease?.trim() ||
      data.facebook?.trim() ||
      data.twitter?.trim() ||
      data.talkingPoints?.trim() ||
      // A bare "call 911" / tip-line label is not a deliverable community request.
      (data.communityRequest?.trim() && assistanceRequestIsSubstantive(data.communityRequest)) ||
      (Array.isArray(data.body) && data.body.some((p) => String(p || "").trim()))
  )
}

export const DEFAULT_MULTI_OUTPUT_SELECTION: MultiOutputSelection = {
  pressRelease: true,
  facebook: false,
  twitter: false,
  talkingPoints: false,
  videoRequest: false,
}

export function parseMultiOutputSelection(raw: unknown): MultiOutputSelection | null {
  if (!raw || typeof raw !== "object") return null
  const o = raw as Record<string, unknown>
  return {
    pressRelease: Boolean(o.pressRelease),
    facebook: Boolean(o.facebook),
    twitter: Boolean(o.twitter),
    talkingPoints: Boolean(o.talkingPoints),
    videoRequest: Boolean(o.videoRequest),
  }
}

export function selectionHasAny(selection: MultiOutputSelection): boolean {
  return Object.values(selection).some(Boolean)
}

export type MultiOutputPreviousDrafts = {
  pressRelease?: string
  facebook?: string
  twitter?: string
  talkingPoints?: string
  communityRequest?: string | null
}

/** Editorial direction for a regenerate — not a source of new facts. */
export type MultiOutputRevision = {
  direction: string
  previousDrafts?: MultiOutputPreviousDrafts
}

export type AncillaryPayload = PressReleasePayload

function withRevisionPayload<T extends object>(
  payload: T,
  revision?: MultiOutputRevision | null
): T | (T & { revisionDirection: string; previousDrafts?: MultiOutputPreviousDrafts }) {
  const direction = revision?.direction?.trim()
  if (!direction) return payload
  return {
    ...payload,
    revisionDirection: direction.slice(0, 1000),
    ...(revision?.previousDrafts ? { previousDrafts: revision.previousDrafts } : {}),
  }
}

export function payloadWantsVideoRequest(payload: AncillaryPayload): boolean {
  return Boolean(
    payload.requestFootage ||
      payload.footageTimeframe?.trim() ||
      payload.whatToLookFor?.trim()
  )
}

const emptyContact = (): PressReleaseDraft["mediaContact"] => ({
  name: "",
  agency: "",
  phone: "",
  secondaryPhone: "",
  email: "",
})

function emptyRelease(): PressReleaseDraft {
  return {
    status: "ready",
    headline: "",
    dateline: { city: "", state: "", releaseDate: "" },
    bodyParagraphs: [],
    boilerplate: "",
    mediaContact: emptyContact(),
    usedFactIds: [],
    detailsToVerify: [],
    humanReviewReason: "",
  }
}

function emptySupplementary(): SupplementaryDraft {
  return {
    status: "ready",
    facebook: "",
    x: "",
    talkingPoints: [],
    usedFactIds: [],
    detailsToVerify: [],
    humanReviewReason: "",
  }
}

function retainSelectedDraftOutputs(
  finalPackage: QualityGateResult["finalPackage"],
  supplementary: SupplementaryDraft,
  assistance: AssistanceDraft | null,
  selection: MultiOutputSelection
): QualityGateResult["finalPackage"] {
  const assistanceRendered = assistance ? renderAssistanceRequest(assistance) : ""
  const retainFacebook =
    selection.facebook && !finalPackage.facebook.trim() && Boolean(supplementary.facebook.trim())
  const retainX =
    selection.twitter && !finalPackage.x.trim() && Boolean(supplementary.x.trim())
  const retainTalkingPoints =
    selection.talkingPoints &&
    finalPackage.talkingPoints.length === 0 &&
    supplementary.talkingPoints.length > 0
  const retainAssistance =
    selection.videoRequest &&
    !finalPackage.assistanceRequest.trim() &&
    Boolean(assistanceRendered.trim())
  const usedFactIds = new Set(finalPackage.usedFactIds)

  if (retainFacebook || retainX || retainTalkingPoints) {
    supplementary.usedFactIds.forEach((id) => usedFactIds.add(id))
  }
  if (retainAssistance) {
    assistance?.usedFactIds.forEach((id) => usedFactIds.add(id))
  }

  return {
    ...finalPackage,
    facebook: retainFacebook ? supplementary.facebook : finalPackage.facebook,
    x: retainX ? supplementary.x : finalPackage.x,
    talkingPoints: retainTalkingPoints
      ? supplementary.talkingPoints
      : finalPackage.talkingPoints,
    assistanceRequest: retainAssistance
      ? assistanceRendered
      : finalPackage.assistanceRequest,
    usedFactIds: [...usedFactIds],
  }
}

function knownFactError(ids: string[], known: Set<string>, call: string): string | null {
  const unknown = ids.filter((id) => !known.has(id))
  return unknown.length ? `${call} returned unknown fact IDs: ${unknown.join(", ")}` : null
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T12:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

export function deterministicChecks(
  payload: PressReleasePayload,
  finalPackage: {
    dateline: { city: string; state: string; releaseDate: string }
    bodyParagraphs: string[]
    mediaContact: PressReleaseDraft["mediaContact"]
    facebook: string
    x: string
    talkingPoints: string[]
    assistanceRequest: string
  },
  selection: MultiOutputSelection,
  options?: { now?: Date }
): { hardBlock: string[]; softIssues: string[]; verify: string[]; package: typeof finalPackage } {
  const hardBlock: string[] = []
  const softIssues: string[] = []
  const verify: string[] = []
  let nextPackage = { ...finalPackage }

  const applyGroundingSanitize = () => {
    const grounding = groundingFactsFromPayload(payload)
    const fields: Array<keyof typeof nextPackage> = [
      "facebook",
      "x",
      "assistanceRequest",
    ]
    for (const field of fields) {
      const value = String(nextPackage[field] || "")
      if (!value) continue
      const cleaned = neutralizeUnauthorizedClaims(value, grounding)
      if (cleaned.neutralized.length) {
        ;(nextPackage as Record<string, unknown>)[field] = cleaned.text
        for (const claimType of cleaned.neutralized) {
          softIssues.push(
            `SaferU removed unsupported “${claimType.replace(/_/g, " ")}” language from the draft.`
          )
        }
      }
    }
    nextPackage = {
      ...nextPackage,
      bodyParagraphs: nextPackage.bodyParagraphs.map((paragraph) => {
        const cleaned = neutralizeUnauthorizedClaims(paragraph, grounding)
        if (cleaned.neutralized.length) {
          for (const claimType of cleaned.neutralized) {
            softIssues.push(
              `SaferU removed unsupported “${claimType.replace(/_/g, " ")}” language from the draft.`
            )
          }
        }
        return cleaned.text
      }),
      talkingPoints: nextPackage.talkingPoints.map((point) => {
        const cleaned = neutralizeUnauthorizedClaims(point, grounding)
        if (cleaned.neutralized.length) {
          for (const claimType of cleaned.neutralized) {
            softIssues.push(
              `SaferU removed unsupported “${claimType.replace(/_/g, " ")}” language from the draft.`
            )
          }
        }
        return cleaned.text
      }),
    }

    const allPublicText = [
      nextPackage.bodyParagraphs.join(" "),
      nextPackage.assistanceRequest,
      nextPackage.facebook,
      nextPackage.x,
      nextPackage.talkingPoints.join(" "),
    ]
      .join(" ")
      .toLowerCase()

    for (const violation of findUnauthorizedClaims(allPublicText, grounding)) {
      softIssues.push(violation.reason)
    }
  }

  applyGroundingSanitize()

  // Deterministic copy guards (invented gender / investigation, tip routing).
  // `fn` receives { list: true } for body paragraphs / talking points, where a fully removed
  // item may be dropped (single-field copy is never blanked).
  const mapCopyFields = (
    fn: (value: string, opts: { list: boolean }) => { text: string; changed: boolean }
  ): boolean => {
    let anyChanged = false
    const apply = (list: boolean) => (value: string): string => {
      if (!value) return value
      const r = fn(value, { list })
      if (r.changed) anyChanged = true
      return r.changed ? r.text : value
    }
    const bodyParagraphs = nextPackage.bodyParagraphs.map(apply(true)).filter((p) => p.trim())
    nextPackage = {
      ...nextPackage,
      bodyParagraphs: bodyParagraphs.length ? bodyParagraphs : nextPackage.bodyParagraphs,
      talkingPoints: nextPackage.talkingPoints.map(apply(true)).filter((p) => p.trim()),
      facebook: apply(false)(nextPackage.facebook),
      x: apply(false)(nextPackage.x),
      assistanceRequest: apply(false)(nextPackage.assistanceRequest),
    }
    return anyChanged
  }
  // Everything the agency supplied (the model's own copy is never part of this corpus).
  const suppliedCorpus = JSON.stringify(payload, (key, value) => (key === "releaseDate" ? undefined : value))

  // Machine-style dates ("2026-11-28") never belong in public copy: render "November 28, 2026".
  mapCopyFields(humanizeIsoDates)

  if (!suppliedTextMentionsGender(suppliedCorpus)) {
    if (mapCopyFields(stripInventedGender)) {
      softIssues.push("SaferU removed gender details that were not in the supplied facts.")
    }
  }
  if (isNonInvestigativeIncidentType(payload.incidentType)) {
    if (
      mapCopyFields((value, { list }) =>
        stripInventedInvestigation(value, { suppliedCorpus, allowEmpty: list })
      )
    ) {
      softIssues.push("SaferU removed investigation language that was not in the supplied facts.")
    }
  }
  if (
    mapCopyFields((value, { list }) => stripInventedCircumstances(value, { suppliedCorpus, allowEmpty: list }))
  ) {
    softIssues.push("SaferU removed a process or sentiment claim that was not in the supplied facts.")
  }
  if (
    mapCopyFields((value, { list }) => stripInventedResolution(value, { suppliedCorpus, allowEmpty: list }))
  ) {
    softIssues.push("SaferU removed a claim that the incident was resolved; it was not in the supplied facts.")
  }
  {
    // A QA pass can remove the sentence naming a line and leave "This line is available…" behind.
    const body = dropOrphanedLineReferences(nextPackage.bodyParagraphs)
    const nonEmptyBody = body.blocks.filter((p) => p.trim())
    const single = (value: string) => dropOrphanedLineReferences([value]).blocks[0] || value
    const facebook = single(nextPackage.facebook)
    const assistanceRequest = single(nextPackage.assistanceRequest)
    if (
      (body.changed && nonEmptyBody.length) ||
      facebook !== nextPackage.facebook ||
      assistanceRequest !== nextPackage.assistanceRequest
    ) {
      nextPackage = {
        ...nextPackage,
        bodyParagraphs: body.changed && nonEmptyBody.length ? nonEmptyBody : nextPackage.bodyParagraphs,
        facebook,
        assistanceRequest,
      }
      softIssues.push("SaferU removed a sentence that referred to contact details no longer in the draft.")
    }
  }
  {
    const route = primaryTipRoute(payload)
    const mediaPhones = [payload.contactPhone, payload.contactPhone2, nextPackage.mediaContact.phone, nextPackage.mediaContact.secondaryPhone]
      .map((p) => String(p || "").trim())
      .filter(Boolean)
    const mediaNames = [payload.contactName, nextPackage.mediaContact.name].map((n) => String(n || "").trim()).filter(Boolean)
    if (route && mapCopyFields((value) => preferTipContactInPublicCopy(value, { route, mediaPhones, mediaNames }))) {
      softIssues.push("SaferU routed tips to the supplied tip line instead of the media contact.")
    }
    if (selection.facebook) {
      const fb = ensureTipLineInSocialPost(nextPackage.facebook, {
        tipLine: payload.tipLine,
        tipLineIsAnonymous: payload.tipLineIsAnonymous,
      })
      if (fb.changed) nextPackage = { ...nextPackage, facebook: fb.text }
    }
    if (selection.twitter) {
      // Repairs a post the schema cut off at 280 chars mid-sentence, and keeps the tip line.
      const xp = fitXPost(nextPackage.x, {
        tipLine: payload.tipLine,
        tipLineIsAnonymous: payload.tipLineIsAnonymous,
        maxLength: 280,
      })
      if (xp.changed) nextPackage = { ...nextPackage, x: xp.text }
      if (xp.degraded && !softIssues.includes(X_SHORTENED_REVIEW_NOTE)) {
        softIssues.push(X_SHORTENED_REVIEW_NOTE)
      }
    }
  }

  // D-3: the dateline must carry the agency-local release date the pipeline resolved.
  // Always render the long form ("November 28, 2026") even when the model returns YYYY-MM-DD.
  const release = resolveReleaseDate(payload, options?.now)
  if (selection.pressRelease && nextPackage.dateline.releaseDate.trim()) {
    const parsed = parseDateDisplayToIso(nextPackage.dateline.releaseDate)
    nextPackage = {
      ...nextPackage,
      dateline: {
        ...nextPackage.dateline,
        releaseDate:
          parsed && parsed !== release.iso
            ? release.display
            : formatReleaseDateDisplay(nextPackage.dateline.releaseDate),
      },
    }
  } else if (
    selection.pressRelease &&
    release.display &&
    nextPackage.dateline.city.trim() &&
    nextPackage.dateline.state.trim()
  ) {
    // A dateline without a date is incomplete; the pipeline already resolved the release date.
    nextPackage = {
      ...nextPackage,
      dateline: { ...nextPackage.dateline, releaseDate: release.display },
    }
  }

  // D-1: with no incident date supplied, never let the release date stand in for it.
  {
    const guarded = guardInventedIncidentDate(nextPackage, {
      releaseIso: release.iso,
      incidentDate: payload.incidentDate,
      agencySuppliedText: JSON.stringify(payload, (key, value) => (key === "releaseDate" ? undefined : value)),
    })
    nextPackage = guarded.package
    softIssues.push(...guarded.notes)
  }

  const allPublicText = [
    nextPackage.bodyParagraphs.join(" "),
    nextPackage.assistanceRequest,
    nextPackage.facebook,
    nextPackage.x,
    nextPackage.talkingPoints.join(" "),
  ]
    .join(" ")
    .toLowerCase()

  if (selection.pressRelease) {
    if (!nextPackage.dateline.city || !nextPackage.dateline.state || !nextPackage.dateline.releaseDate) {
      softIssues.push("The press-release dateline is incomplete.")
    }
    const normalized = nextPackage.bodyParagraphs.map((p) => p.trim().toLowerCase()).filter(Boolean)
    if (new Set(normalized).size !== normalized.length) {
      softIssues.push("The release contains duplicate paragraphs.")
    }
  }
  if (nextPackage.x.length > 280) {
    // Later guards can lengthen the post. Never ship an over-limit X post or a mid-sentence cut.
    const xp = fitXPost(nextPackage.x, { maxLength: 280 })
    nextPackage = { ...nextPackage, x: xp.text.trim().slice(0, 280) }
    if (!softIssues.includes(X_SHORTENED_REVIEW_NOTE)) softIssues.push(X_SHORTENED_REVIEW_NOTE)
  }
  const exactAddress = payload.exactAddress?.trim()
  if (
    exactAddress &&
    !payload.publishExactAddress &&
    [nextPackage.bodyParagraphs.join(" "), nextPackage.assistanceRequest].some((text) =>
      text.toLowerCase().includes(exactAddress.toLowerCase())
    )
  ) {
    hardBlock.push("An exact address appears despite the publication policy.")
  }
  for (const person of payload.persons || []) {
    const prohibitedName = (person.isMinor || payload.protectedVictim) && person.name.trim()
    if (prohibitedName && allPublicText.includes(person.name.trim().toLowerCase())) {
      hardBlock.push("A juvenile or protected-person name appears in public copy.")
      break
    }
  }
  if (payload.incidentDate && !validDate(payload.incidentDate)) verify.push("Confirm the incident date.")
  if (payload.incidentTime && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(payload.incidentTime)) {
    verify.push("Confirm the incident time.")
  }
  const contact = nextPackage.mediaContact
  if (selection.pressRelease) {
    if (!contact.name) verify.push("Confirm the media contact name.")
    if (!contact.phone) verify.push("Confirm the media contact phone number.")
    else if (!/^[+()0-9.\-\s/extEXT]+$/.test(contact.phone)) verify.push("Confirm the media contact phone format.")
    if (!contact.email) verify.push("Confirm the media contact email.")
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)) verify.push("Confirm the media contact email format.")
  }
  if (payload.onlineTipsUrl) {
    try {
      const url = new URL(payload.onlineTipsUrl)
      if (!["http:", "https:"].includes(url.protocol)) verify.push("Confirm the online tip URL.")
    } catch {
      verify.push("Confirm the online tip URL.")
    }
  }
  if (
    selection.videoRequest &&
    payload.tipLine?.trim() &&
    !nextPackage.assistanceRequest.includes(payload.tipLine.trim())
  ) {
    nextPackage = {
      ...nextPackage,
      assistanceRequest: ensureTipLineInRenderedRequest(
        nextPackage.assistanceRequest,
        payload.tipLine,
        payload.tipLineIsAnonymous
      ),
    }
    softIssues.push("SaferU restored the supplied tip line in the community request.")
  }
  return { hardBlock, softIssues, verify, package: nextPackage }
}

export async function generateMultiOutput(
  payload: AncillaryPayload,
  selection: MultiOutputSelection = {
    pressRelease: true,
    facebook: true,
    twitter: true,
    talkingPoints: true,
    videoRequest: true,
  },
  revision?: MultiOutputRevision | null,
  agencyVoiceBrief?: string
): Promise<AiResult<MultiOutputResult>> {
  if (!selectionHasAny(selection)) {
    return { ok: false, reason: "invalid_json", detail: "Select at least one output to generate." }
  }
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) return { ok: false, reason: "missing_api_key" }
  const normalizedPayload = {
    ...payload,
    requestFootage: selection.videoRequest ? true : Boolean(payload.requestFootage),
  }
  // Agency-local calendar date (never the UTC date, which is "tomorrow" every US evening).
  const { iso: releaseDateIso, display: releaseDateDisplay } = resolveReleaseDate(payload)
  const normalized = buildCall1UserPayload(normalizedPayload, {
    releaseDateDisplay,
    releaseDateIso,
    wordCountMin: INCIDENT_MIN,
    wordCountMax: INCIDENT_MAX,
  })
  const knownIds = new Set(normalized.publicationFacts.map((fact) => fact.id))
  const needsReleaseContext =
    selection.pressRelease || selection.facebook || selection.twitter || selection.talkingPoints
  const activeRevision =
    revision?.direction?.trim()
      ? {
          direction: revision.direction.trim().slice(0, 1000),
          previousDrafts: revision.previousDrafts,
        }
      : null

  let tokensUsed = 0

  const voiceBrief = agencyVoiceBrief?.trim().slice(0, 2500) || ""
  const withVoice = <T extends Record<string, unknown>>(p: T) =>
    voiceBrief ? { ...p, agencyVoiceMemory: voiceBrief } : p

  let releaseDraft = emptyRelease()
  if (needsReleaseContext) {
    const result = await generateStructuredPressReleaseDraft(
      normalizedPayload,
      activeRevision,
      voiceBrief || undefined
    )
    if (!result.ok) return result
    tokensUsed += result.tokensUsed ?? 0
    releaseDraft = result.data
    const idError = knownFactError(releaseDraft.usedFactIds, knownIds, "Call 1")
    if (idError) return { ok: false, reason: "invalid_json", detail: idError }
    if (releaseDraft.bodyParagraphs.length && !releaseDraft.usedFactIds.length) {
      return { ok: false, reason: "invalid_json", detail: "Call 1 omitted fact citations." }
    }
  }

  const { default: OpenAI } = await import("openai")
  const openai = new OpenAI({ apiKey })
  const draftModel = experimentalPressDraftModel() || undefined
  let supplementary = emptySupplementary()
  if (selection.facebook || selection.twitter || selection.talkingPoints) {
    const result = await runPioStructuredCall(
      openai,
      SUPPLEMENTARY_DRAFT_PROMPT + pressWritingIntelligenceAddendum(),
      withVoice(
        withRevisionPayload(
          {
            normalized,
            pressReleaseDraft: releaseDraft,
            requested: {
              facebook: selection.facebook,
              x: selection.twitter,
              talkingPoints: selection.talkingPoints,
            },
          },
          activeRevision
        )
      ),
      SUPPLEMENTARY_RESPONSE_FORMAT,
      supplementaryDraftSchema,
      2400,
      0.1,
      draftModel ? { model: draftModel } : undefined
    )
    if (!result.ok) return result
    tokensUsed += result.tokensUsed ?? 0
    supplementary = result.data
    const idError = knownFactError(supplementary.usedFactIds, knownIds, "Call 2")
    if (idError) return { ok: false, reason: "invalid_json", detail: idError }
    if (
      (supplementary.facebook || supplementary.x || supplementary.talkingPoints.length) &&
      !supplementary.usedFactIds.length
    ) {
      return { ok: false, reason: "invalid_json", detail: "Call 2 omitted fact citations." }
    }
  }

  let assistance: AssistanceDraft | null = null
  if (selection.videoRequest) {
    const call3Facts = buildCall3UserPayloadFromPressRelease(normalizedPayload)
    const result = await generateStructuredCommunityRequest(
      withVoice(
        withRevisionPayload(
          {
            normalized,
            assistanceFacts: call3Facts,
            requested: true,
            instruction:
              "Draft a public-assistance, witness, or video request only from supported facts. Include every supplied submission method.",
          },
          activeRevision
        )
      )
    )
    if (!result.ok) return result
    tokensUsed += result.tokensUsed ?? 0
    assistance = result.data
    const idError = knownFactError(assistance.usedFactIds, knownIds, "Call 3")
    if (idError) return { ok: false, reason: "invalid_json", detail: idError }
    if (assistance.paragraphs.length && !assistance.usedFactIds.length) {
      return { ok: false, reason: "invalid_json", detail: "Call 3 omitted fact citations." }
    }
  }

  const gateResult = await runPioStructuredCall(
    openai,
    PIO_QUALITY_GATE_PROMPT + pressEditorialIntelligenceAddendum(),
    withRevisionPayload(
      {
        normalized,
        selectedOutputs: selection,
        drafts: {
          pressRelease: releaseDraft,
          supplementary,
          assistance,
          assistanceRendered: assistance
            ? ensureTipLineInRenderedRequest(
                renderAssistanceRequest(assistance),
                normalizedPayload.tipLine,
                normalizedPayload.tipLineIsAnonymous
              )
            : "",
        },
        instruction:
          "Review all selected drafts. Keep unselected finalPackage fields empty. Correct safely or require human review.",
      },
      activeRevision
    ),
    QUALITY_GATE_RESPONSE_FORMAT,
    qualityGateSchema,
    6000,
    0,
    { useExperimentalGateModel: true }
  )
  if (!gateResult.ok) return gateResult
  tokensUsed += gateResult.tokensUsed ?? 0
  const gate = gateResult.data
  // Always retain Call 1–3 drafts when the gate leaves selected fields empty —
  // including needs_human_review — so customers still receive a usable draft.
  let finalPackage = retainSelectedDraftOutputs(
    gate.finalPackage,
    supplementary,
    assistance,
    selection
  )
  if (
    selection.pressRelease &&
    !finalPackage.bodyParagraphs.some((p) => p.trim()) &&
    releaseDraft.bodyParagraphs.some((p) => p.trim())
  ) {
    finalPackage = {
      ...finalPackage,
      headline: finalPackage.headline.trim() || releaseDraft.headline,
      dateline: finalPackage.dateline.city
        ? finalPackage.dateline
        : releaseDraft.dateline,
      bodyParagraphs: releaseDraft.bodyParagraphs,
      boilerplate: finalPackage.boilerplate || releaseDraft.boilerplate,
      mediaContact: finalPackage.mediaContact.name
        ? finalPackage.mediaContact
        : releaseDraft.mediaContact,
      usedFactIds: [...new Set([...finalPackage.usedFactIds, ...releaseDraft.usedFactIds])],
    }
  }
  if (selection.videoRequest) {
    const fromDraft = assistance
      ? ensureTipLineInRenderedRequest(
          renderAssistanceRequest(assistance),
          normalizedPayload.tipLine,
          normalizedPayload.tipLineIsAnonymous
        )
      : ""
    // Never ship a 911-only community request; always carry the supplied tip line.
    finalPackage.assistanceRequest = finalizeCommunityRequest(
      finalPackage.assistanceRequest,
      fromDraft,
      normalizedPayload
    ).text
  }
  const idError = knownFactError(finalPackage.usedFactIds, knownIds, "Call 4")
  if (idError) return { ok: false, reason: "invalid_json", detail: idError }
  if (
    gate.status !== "needs_human_review" &&
    !finalPackage.usedFactIds.length &&
    finalPackage.bodyParagraphs.some((p) => p.trim())
  ) {
    return { ok: false, reason: "invalid_json", detail: "Call 4 omitted fact citations." }
  }

  const checks = deterministicChecks(
    { ...payload, releaseDate: releaseDateIso },
    finalPackage,
    selection
  )
  finalPackage = {
    ...finalPackage,
    ...checks.package,
    bodyParagraphs: checks.package.bodyParagraphs,
    talkingPoints: checks.package.talkingPoints,
  }
  if (
    finalPackage.headline &&
    !suppliedTextMentionsGender(JSON.stringify(payload, (key, value) => (key === "releaseDate" ? undefined : value)))
  ) {
    finalPackage = { ...finalPackage, headline: stripInventedGender(finalPackage.headline).text }
  }
  if (finalPackage.headline) {
    finalPackage = { ...finalPackage, headline: humanizeIsoDates(finalPackage.headline).text }
  }

  const materialConflict = normalized.normalizationWarnings.some((warning) =>
    warning.startsWith("Material conflict")
  )
  const priorHumanReview = [releaseDraft, supplementary, assistance]
    .filter((draft): draft is PressReleaseDraft | SupplementaryDraft | AssistanceDraft => Boolean(draft))
    .filter((draft) => draft.status === "needs_human_review")

  // Hard-block only for true safety/legal issues (or material input conflicts).
  // Soft QA / missing optional facts → return a usable draft with non-blocking notes.
  const hardBlockReasons = [
    ...checks.hardBlock,
    ...(materialConflict
      ? normalized.normalizationWarnings.filter((warning) => warning.startsWith("Material conflict"))
      : []),
  ]
  const withholdOutputs = hardBlockReasons.length > 0

  // Notes written by the models can be unintelligible or contradict the final copy; our own
  // deterministic notes are accurate by construction and are never filtered.
  const publicTextForNotes = [
    finalPackage.headline,
    finalPackage.bodyParagraphs.join(" "),
    finalPackage.facebook,
    finalPackage.x,
    finalPackage.talkingPoints.join(" "),
    finalPackage.assistanceRequest,
  ].join(" ")
  const modelNotes = sanitizeReviewNotes(
    [
      ...releaseDraft.detailsToVerify,
      ...supplementary.detailsToVerify,
      ...(assistance?.detailsToVerify || []),
      ...gate.detailsToVerify,
      ...(withholdOutputs ? [] : priorHumanReview.map((draft) => draft.humanReviewReason)),
      ...(withholdOutputs || gate.status !== "needs_human_review" ? [] : [gate.humanReviewReason]),
    ],
    publicTextForNotes
  )
  // If the reviewer asked for a closer read but every note it wrote was filtered out, say so plainly
  // rather than labelling the draft "review notes" with nothing to review.
  const genericReviewNote =
    !withholdOutputs && gate.status === "needs_human_review" && modelNotes.length === 0
      ? ["SaferU flagged this draft for a closer read. Check every detail against your case facts before publishing."]
      : []
  const detailsToVerify = [
    ...normalized.normalizationWarnings,
    ...modelNotes,
    ...genericReviewNote,
    ...checks.verify,
    ...checks.softIssues,
    ...hardBlockReasons,
  ]
    .map((value) => String(value || "").trim())
    .filter(Boolean)
  const uniqueDetails = [...new Set(detailsToVerify)]

  const humanReviewReason = withholdOutputs
    ? hardBlockReasons.join(" ")
    : ""

  const publicRelease =
    selection.pressRelease && !withholdOutputs ? renderStructuredPressRelease(finalPackage) : ""

  const hasDraftContent = Boolean(
    publicRelease.trim() ||
      (selection.facebook && finalPackage.facebook.trim()) ||
      (selection.twitter && finalPackage.x.trim()) ||
      (selection.talkingPoints && finalPackage.talkingPoints.some((p) => p.trim())) ||
      (selection.videoRequest && finalPackage.assistanceRequest.trim())
  )

  let statusLabel: MultiOutputResult["statusLabel"]
  let qualityStatus: MultiOutputResult["qualityStatus"]
  if (withholdOutputs) {
    statusLabel = "Needs confirmation"
    qualityStatus = "needs_human_review"
  } else if (gate.status === "approved_with_revisions" || checks.softIssues.length > 0) {
    statusLabel = uniqueDetails.length ? "Draft ready — review notes" : "SaferU reviewed"
    qualityStatus = "approved_with_revisions"
  } else if (uniqueDetails.length) {
    statusLabel = "Draft ready — review notes"
    qualityStatus = gate.status === "needs_human_review" ? "approved_with_revisions" : gate.status
  } else if (gate.status === "needs_human_review" && hasDraftContent) {
    // Model asked for confirmation, but we still return the draft with notes.
    statusLabel = "Draft ready — review notes"
    qualityStatus = "approved_with_revisions"
  } else {
    statusLabel = "Ready for agency review"
    qualityStatus = gate.status === "needs_human_review" ? "approved" : gate.status
  }

  return {
    ok: true,
    tokensUsed,
    data: {
      pressRelease: publicRelease,
      facebook: selection.facebook && !withholdOutputs ? finalPackage.facebook : "",
      twitter: selection.twitter && !withholdOutputs ? finalPackage.x : "",
      talkingPoints:
        selection.talkingPoints && !withholdOutputs
          ? formatTalkingPointsForDisplay(finalPackage.talkingPoints)
          : "",
      communityRequest:
        selection.videoRequest && !withholdOutputs ? finalPackage.assistanceRequest || null : null,
      headline: withholdOutputs ? "" : finalPackage.headline,
      body: withholdOutputs ? [] : finalPackage.bodyParagraphs,
      mediaContact: withholdOutputs ? emptyContact() : finalPackage.mediaContact,
      detailsToVerify: uniqueDetails,
      humanReviewReason,
      qualityStatus,
      statusLabel,
      revisionsMade: sanitizeReviewNotes(gate.revisionsMade, publicTextForNotes),
    },
  }
}
