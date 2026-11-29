/**
 * Deterministic post-checks for Press Center copy (pure; no server-only imports).
 *
 *  - Invented gender: strip gendered nouns/pronouns when the agency never supplied gender.
 *  - Invented investigation: prevention / advisory releases must not claim an investigation
 *    or "recent incidents" the agency never mentioned.
 *  - Tip routing: a supplied tip line / detective contact is preferred over the media contact
 *    whenever copy asks the public for tips, video, or information.
 */

import { resolveTipLineAnonymity, splitSentences } from "./pio-claim-grounding"

// ---------------------------------------------------------------------------
// Invented gender
// ---------------------------------------------------------------------------

const GENDER_TERM_RE =
  /\b(?:male|males|female|females|man|men|woman|women|boy|boys|girl|girls|he|she|his|hers|her|him|himself|herself|gentleman|lady|mr|mrs|ms|sir)\b/i

/** True when the agency-supplied text itself states or implies a gender. */
export function suppliedTextMentionsGender(corpus: string): boolean {
  return GENDER_TERM_RE.test(corpus || "")
}

function matchCase(source: string, replacement: string): string {
  if (source === source.toUpperCase() && source.length > 1) return replacement.toUpperCase()
  if (/^[A-Z]/.test(source)) return replacement.charAt(0).toUpperCase() + replacement.slice(1)
  return replacement
}

const NOUN_AFTER_GENDER_ADJ =
  "victim|suspect|subject|individual|person|driver|resident|juvenile|adult|pedestrian|cyclist|occupant|passenger|witness|patient"

/**
 * Remove gendered nouns / pronouns. Callers must only use this when the supplied facts contain no
 * gender (see {@link suppliedTextMentionsGender}).
 */
export function stripInventedGender(text: string): { text: string; changed: boolean } {
  if (!text || !GENDER_TERM_RE.test(text)) return { text, changed: false }
  let t = text

  // "adult male" / "adult female" → "adult"
  t = t.replace(/\b(adult|juvenile)\s+(?:male|female|man|woman)\b/gi, (_m, adj: string) => adj)
  // "young man" → "young adult"
  t = t.replace(/\b(young|elderly|older|middle-aged)\s+(?:male|female|man|woman)\b/gi, (_m, adj: string) => `${adj} adult`)
  // "male victim" → "victim"
  t = t.replace(new RegExp(`\\b(?:male|female)\\s+(${NOUN_AFTER_GENDER_ADJ})\\b`, "gi"), (_m, noun: string) => noun)
  // "a man", "the woman", "a male"
  t = t.replace(/\b(a|an|one|the)\s+(?:male|female|man|woman|gentleman|lady|boy|girl)\b/gi, (_m, art: string) => {
    const lower = art.toLowerCase()
    if (lower === "the") return `${art} individual`
    if (lower === "one") return `${art} person`
    return `${matchCase(art, "a")} person`
  })

  // Subject pronoun + agreeing verb: "He was" → "They were"
  const verbFix = (verb: string): string => {
    const v = verb.toLowerCase()
    const map: Record<string, string> = {
      was: "were",
      is: "are",
      has: "have",
      does: "do",
      "wasn't": "weren't",
      "isn't": "aren't",
      "hasn't": "haven't",
      "doesn't": "don't",
    }
    return matchCase(verb, map[v] ?? v)
  }
  t = t.replace(
    /\b(he|she)\b((?:\s+\w+ly)?)\s+(was|is|has|does|wasn't|isn't|hasn't|doesn't)\b/gi,
    (_m, pron: string, adv: string, verb: string) => `${matchCase(pron, "they")}${adv} ${verbFix(verb)}`
  )
  t = t.replace(/\b(he|she)['’]s\s+(been|gone)\b/gi, (_m, pron: string, w: string) => `${matchCase(pron, "they")}'ve ${w}`)
  t = t.replace(/\b(he|she)['’]s\b/gi, (_m, pron: string) => `${matchCase(pron, "they")}'re`)
  t = t.replace(/\b(?:he|she)\b/gi, (m) => matchCase(m, "they"))

  // Object / possessive pronouns
  t = t.replace(/\b(?:himself|herself)\b/gi, (m) => matchCase(m, "themselves"))
  t = t.replace(/\bhis\b/gi, (m) => matchCase(m, "their"))
  t = t.replace(/\bhers\b/gi, (m) => matchCase(m, "theirs"))
  t = t.replace(/\bhim\b/gi, (m) => matchCase(m, "them"))
  t = t.replace(
    /\bher\b(?=\s*(?:[.,;:!?]|$)|\s+(?:to|in|at|on|with|by|from|for|and|or|safely|home|about|into|out|back)\b)/gi,
    (m) => matchCase(m, "them")
  )
  t = t.replace(/\bher\b/gi, (m) => matchCase(m, "their"))

  return { text: t, changed: t !== text }
}

// ---------------------------------------------------------------------------
// Invented investigation (prevention / advisory releases)
// ---------------------------------------------------------------------------

const NON_INVESTIGATIVE_TYPE_RE =
  /prevention|reminder|awareness|advisory|safety[\s_-]*tip|preparedness|weather|closure|community|event|public[\s_-]*notice|notice|traffic|crash|collision/i

export function isNonInvestigativeIncidentType(incidentType: string | null | undefined): boolean {
  const type = String(incidentType || "")
  return Boolean(type) && NON_INVESTIGATIVE_TYPE_RE.test(type) && !/investigat|arrest|shooting|burglary|missing/i.test(type)
}

/**
 * Whether an investigation should be treated as ongoing when the caller did not say.
 * An explicit boolean always wins. When it is unspecified, only incident types that are actually
 * investigated default to "ongoing"; a crime-prevention reminder or weather advisory must not
 * silently inherit "investigation ongoing" (it would license invented investigation language).
 */
export function resolveInvestigationOngoing(
  explicit: unknown,
  incidentType: string | null | undefined
): boolean {
  if (typeof explicit === "boolean") return explicit
  return !isNonInvestigativeIncidentType(incidentType)
}

const INVESTIGATION_CLAIM_RE = /\binvestigat(?:e|es|ed|ing|ion|ions|ors?)\b/i
const RECENT_INCIDENT_CLAIM_RE =
  /\b(?:recent|rash of|string of|series of|spate of|rise in|increase in|surge in|wave of)\s+(?:\w+[\s-]+){0,2}(?:thefts?|burglar(?:y|ies)|break-?ins?|crimes?|incidents?|robber(?:y|ies)|larcen(?:y|ies))\b/i

function dropSentences(
  text: string,
  shouldDrop: (sentence: string) => boolean,
  allowEmpty = false
): { text: string; changed: boolean } {
  if (!text) return { text, changed: false }
  let changed = false
  const lines = text.split("\n").map((line) => {
    if (!line.trim()) return line
    const kept = splitSentences(line).filter((s) => {
      const drop = shouldDrop(s)
      if (drop) changed = true
      return !drop
    })
    return kept.join(" ")
  })
  if (!changed) return { text, changed: false }
  const next = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim()
  // Never blank a whole field (callers that handle empty paragraphs may opt in).
  if (!/[A-Za-z0-9]/.test(next)) return allowEmpty ? { text: "", changed: true } : { text, changed: false }
  return { text: next, changed: true }
}

/**
 * Remove sentences that claim an investigation / recent incidents when the agency's own notes
 * never mention them and the release type is non-investigative (prevention, advisory, weather…).
 */
export function stripInventedInvestigation(
  text: string,
  options: { suppliedCorpus: string; allowEmpty?: boolean }
): { text: string; changed: boolean } {
  const corpus = options.suppliedCorpus || ""
  const corpusHasInvestigation = INVESTIGATION_CLAIM_RE.test(corpus)
  const corpusHasRecent = RECENT_INCIDENT_CLAIM_RE.test(corpus) || /\brecent\b/i.test(corpus)
  return dropSentences(text, (sentence) => {
    if (!corpusHasInvestigation && INVESTIGATION_CLAIM_RE.test(sentence)) return true
    if (!corpusHasRecent && RECENT_INCIDENT_CLAIM_RE.test(sentence)) return true
    return false
  }, options.allowEmpty)
}

// ---------------------------------------------------------------------------
// Invented resolution ("The situation has since been resolved; normal traffic flow has resumed.")
// ---------------------------------------------------------------------------

const RESOLUTION_SUPPLIED_RE = /\b(?:resolved|reopen(?:ed|s)?|resumed|resumes|restored|all[\s-]clear|cleared|has ended|have ended)\b/i
const RESOLUTION_CLAIM_RE =
  /\b(?:(?:has|have)\s+(?:since\s+)?(?:been\s+)?(?:resolved|cleared|reopened|resumed|restored)|(?:was|were|is|are)\s+(?:since\s+)?(?:resolved|reopened|restored)|(?:normal|regular)\s+(?:traffic\s+)?(?:flow|operations|conditions|service)\b[^.!?]*\b(?:resum\w+|return\w*|restor\w+)|since\s+(?:been\s+)?(?:resolved|reopened))\b/i

/**
 * Remove sentences that report an incident as resolved / traffic as restored when the agency's
 * notes never say so (e.g. notes say "use alt routes while clearing").
 */
export function stripInventedResolution(
  text: string,
  options: { suppliedCorpus: string; allowEmpty?: boolean }
): { text: string; changed: boolean } {
  if (RESOLUTION_SUPPLIED_RE.test(options.suppliedCorpus || "")) return { text, changed: false }
  return dropSentences(text, (sentence) => RESOLUTION_CLAIM_RE.test(sentence), options.allowEmpty)
}

// ---------------------------------------------------------------------------
// Invented circumstances / process claims ("Detectives are gathering evidence", "concerned for
// their well-being") that the agency never supplied.
// ---------------------------------------------------------------------------

const CIRCUMSTANCE_CLAIMS: Array<{ re: RegExp; supplied: RegExp }> = [
  {
    re: /\b(?:following|pursuing|chasing)\s+(?:up\s+on\s+)?(?:all\s+|several\s+|multiple\s+|any\s+|new\s+)?leads\b/i,
    supplied: /\bleads?\b/i,
  },
  {
    re: /\b(?:gathering|collecting|processing)\s+(?:the\s+)?(?:evidence|scene)\b|\bon\s+(?:the\s+)?scene\s+(?:gathering|collecting|processing)\b/i,
    supplied: /\bevidence\b/i,
  },
  {
    re: /\b(?:(?:are|is|remain)\s+)?concerned\s+(?:for|about)\b|\bwell-?being\b|\bsafety\s+of\s+(?:the\s+)?(?:missing|individual|adult|person)\b/i,
    supplied: /\bconcern|well-?being|welfare|at\s+risk|vulnerable|endangered\b/i,
  },
  {
    re: /\bunable\s+to\s+(?:make\s+contact|reach|locate)\b/i,
    supplied: /\bunable\s+to\b/i,
  },
]

/** Drop sentences carrying process / sentiment claims that the supplied notes never made. */
export function stripInventedCircumstances(
  text: string,
  options: { suppliedCorpus: string; allowEmpty?: boolean }
): { text: string; changed: boolean } {
  const corpus = options.suppliedCorpus || ""
  const active = CIRCUMSTANCE_CLAIMS.filter((c) => !c.supplied.test(corpus))
  if (!active.length) return { text, changed: false }
  return dropSentences(text, (sentence) => active.some((c) => c.re.test(sentence)), options.allowEmpty)
}

// ---------------------------------------------------------------------------
// Orphaned references ("This line is available…" after the sentence naming the line was removed)
// ---------------------------------------------------------------------------

const ORPHAN_REFERENCE_RE = /^(?:This|That|The)\s+(?:non-emergency\s+|tip\s+|phone\s+)?(?:line|number|hotline)\b/i
const LINE_MENTION_RE = /\b(?:line|number|hotline|phone|call|dial)\b/i

/**
 * After a QA pass removes a sentence, a later sentence can be left pointing at it ("This line is
 * available for residents…"). Drop such sentences when nothing earlier in the copy names a line.
 * `blocks` are consecutive paragraphs/fields read in order.
 */
export function dropOrphanedLineReferences(blocks: string[]): { blocks: string[]; changed: boolean } {
  let changed = false
  let seen = ""
  const out = blocks.map((block) => {
    if (!block) return block
    const kept = splitSentences(block).filter((sentence) => {
      const orphan = ORPHAN_REFERENCE_RE.test(sentence) && !LINE_MENTION_RE.test(seen)
      if (orphan) changed = true
      else seen += ` ${sentence}`
      return !orphan
    })
    return kept.join(" ")
  })
  return changed ? { blocks: out, changed } : { blocks, changed: false }
}

// ---------------------------------------------------------------------------
// Tip routing
// ---------------------------------------------------------------------------

const PUBLIC_ASK_RE =
  /\b(?:video|footage|tips?|information|witness(?:es)?|anyone|contact|call|reach out|submit|come forward|help locat\w*)\b/i
const MEDIA_ONLY_RE = /\b(?:media|press|inquir\w*|interview\w*|reporters?)\b/i

export type TipRoute = { value: string; kind: "tip_line" | "detective" }

/** The contact the public should use for tips: tip line first, then detective contact. */
export function primaryTipRoute(input: {
  tipLine?: string | null
  detectiveContact?: string | null
}): TipRoute | null {
  const tip = (input.tipLine || "").trim()
  if (tip) return { value: tip, kind: "tip_line" }
  const detective = (input.detectiveContact || "").trim()
  if (detective) return { value: detective, kind: "detective" }
  return null
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/**
 * Replace media-office contact details used as the *public tip* route with the supplied tip line /
 * detective contact. Media-inquiry sentences are left alone.
 */
export function preferTipContactInPublicCopy(
  text: string,
  options: {
    route: TipRoute | null
    mediaPhones: string[]
    mediaNames?: string[]
  }
): { text: string; changed: boolean } {
  const route = options.route
  const phones = options.mediaPhones.map((p) => p.trim()).filter(Boolean)
  if (!route || !phones.length || !text) return { text, changed: false }
  const label = route.kind === "tip_line" ? "the tip line at" : "detectives at"
  const names = ["Public Information Office", "Public Information Officer", "PIO", "Media Relations", ...(options.mediaNames || [])]
    .map((n) => n.trim())
    .filter(Boolean)
  const nameGroup = names.map(escapeRe).join("|")

  return dropOrRewriteSentences(text, (sentence) => {
    if (sentence.includes(route.value)) return sentence
    if (MEDIA_ONLY_RE.test(sentence) || !PUBLIC_ASK_RE.test(sentence)) return sentence
    let next = sentence
    for (const phone of phones) {
      if (!next.includes(phone)) continue
      const withName = new RegExp(`(?:the\\s+|our\\s+)?(?:${nameGroup})(?:\\s+(?:at|on|via))?\\s*${escapeRe(phone)}`, "gi")
      next = next.replace(withName, `${label} ${route.value}`)
      next = next.split(phone).join(route.value)
    }
    return next
      .replace(/\s+to discuss (?:the\s+)?(?:submission|how to submit)[^.!?]*/i, "")
      .replace(/\b(the tip line at)\s+the tip line at\b/gi, "$1")
  })
}

function dropOrRewriteSentences(
  text: string,
  rewrite: (sentence: string) => string
): { text: string; changed: boolean } {
  let changed = false
  const lines = text.split("\n").map((line) => {
    if (!line.trim()) return line
    return splitSentences(line)
      .map((s) => {
        const next = rewrite(s)
        if (next !== s) changed = true
        return next
      })
      .join(" ")
  })
  return changed ? { text: lines.join("\n"), changed } : { text, changed: false }
}

/**
 * The strict output schema caps X posts at 280 characters, so an over-long draft arrives cut off
 * mid-sentence ("…a Hispanic male,"). Repair that: drop the incomplete tail, and keep room for the
 * supplied tip line when the post asks the public for information.
 */
export function fitXPost(
  text: string,
  options: { tipLine?: string | null; tipLineIsAnonymous?: boolean | null; maxLength?: number }
): { text: string; changed: boolean; degraded?: boolean } {
  const max = options.maxLength ?? 280
  const original = (text || "").trim()
  if (!original) return { text, changed: false }

  const endsComplete = (s: string) => /[.!?]["”’)]?$|https?:\/\/\S+$|#\w+$/.test(s.trim())
  let sentences = splitSentences(original)
  let degraded = false
  if (!endsComplete(original) && sentences.length > 1) {
    sentences = sentences.slice(0, -1)
  } else if (!endsComplete(original) && sentences.length === 1 && original.length >= max - 30) {
    // One sentence that ran into the cap and stops mid-thought: close it at its last clause.
    sentences = [shortenSentenceToFit(original, original.length - 1)]
    degraded = true
  }

  const tip = (options.tipLine || "").trim()
  const anonymity = resolveTipLineAnonymity({ tipLine: tip, tipLineIsAnonymous: options.tipLineIsAnonymous })
  const label = tip ? (anonymity === "anonymous" ? `Anonymous tip line: ${tip}` : `Tip line: ${tip}`) : ""
  const asks = SOCIAL_ASK_RE.test(original)
  const needsTip = Boolean(tip) && asks && !original.includes(tip)
  const alreadyHasTip = Boolean(tip) && original.includes(tip)

  const assemble = (parts: string[]) => {
    const body = parts.join(" ").trim()
    return needsTip ? `${body} ${label}`.trim() : body
  }
  // Keep the tip line (when present/needed) even if later sentences must go; never drop the lead.
  let result = assemble(sentences)
  while (result.length > max && sentences.length > 1) {
    const tipSentenceIdx = alreadyHasTip ? sentences.findIndex((s) => s.includes(tip)) : -1
    const removable = sentences.map((_, i) => i).filter((i) => i !== 0 && i !== tipSentenceIdx)
    if (!removable.length) break
    sentences = sentences.filter((_, i) => i !== removable[removable.length - 1])
    result = assemble(sentences)
  }
  if (result.length > max) {
    // The lead sentence alone is too long. Never leave a dangling clause and never cut the tip line.
    const appendLabel = needsTip
    const reserve = appendLabel ? label.length + 1 : 0
    const bodyMax = max - reserve >= MIN_X_BODY ? max - reserve : max
    const keepLabel = appendLabel && bodyMax === max - reserve
    const body = sentences.join(" ").trim()
    const shortened = shortenSentenceToFit(body, bodyMax)
    degraded = true
    result = keepLabel ? `${shortened} ${label}`.trim() : shortened
  }
  if (result === original) return { text, changed: false }
  return degraded ? { text: result, changed: true, degraded: true } : { text: result, changed: true }
}

const MIN_X_BODY = 40

/**
 * Shorten one over-long sentence to `max` characters without a dangling fragment: prefer the last
 * complete clause (cut at a comma, semicolon or dash) closed with a period; otherwise fall back to a
 * word boundary with an ellipsis. Always returns at most `max` characters.
 */
export function shortenSentenceToFit(text: string, max: number): string {
  const body = text.trim()
  if (body.length <= max) return body
  const window = body.slice(0, max)
  const clauseCut = Math.max(
    window.lastIndexOf(", "),
    window.lastIndexOf("; "),
    window.lastIndexOf(" – "),
    window.lastIndexOf(" — "),
    window.lastIndexOf(" - ")
  )
  if (clauseCut >= MIN_X_BODY) {
    const clause = window.slice(0, clauseCut).replace(/[,;:\s–—-]+$/, "")
    return /[.!?]$/.test(clause) ? clause : `${clause}.`
  }
  const cut = body.slice(0, Math.max(max - 1, 0))
  const atWord = cut.lastIndexOf(" ") > 0 ? cut.slice(0, cut.lastIndexOf(" ")) : cut
  return `${atWord.replace(/[,;:\s]+$/, "")}…`
}

const SOCIAL_ASK_RE =
  /\b(?:video|footage|information|tips?|anyone with|come forward|help locat\w*|locating|whereabouts|if you (?:saw|have|know))\b/i

/**
 * Social posts that ask the public for help must carry the supplied tip line.
 * X posts only get it when it fits in `maxLength`.
 */
export function ensureTipLineInSocialPost(
  text: string,
  options: { tipLine?: string | null; tipLineIsAnonymous?: boolean | null; maxLength?: number }
): { text: string; changed: boolean } {
  const tip = (options.tipLine || "").trim()
  const body = (text || "").trim()
  if (!tip || !body || body.includes(tip) || !SOCIAL_ASK_RE.test(body)) return { text, changed: false }
  const anonymity = resolveTipLineAnonymity({ tipLine: tip, tipLineIsAnonymous: options.tipLineIsAnonymous })
  const label = anonymity === "anonymous" ? `Anonymous tip line: ${tip}` : `Tip line: ${tip}`
  const separator = options.maxLength ? " " : "\n\n"
  const next = `${body}${separator}${label}`
  if (options.maxLength && next.length > options.maxLength) return { text, changed: false }
  return { text: next, changed: true }
}
