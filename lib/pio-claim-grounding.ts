/**
 * Detect unauthorized semantic claims in PIO writing relative to supplied facts.
 * Complements usedFactIds checks — catches meaning additions the model "grounds" loosely.
 */

export type GroundingViolation = {
  claimType: string
  matched: string
  reason: string
}

const CLAIM_PATTERNS: Array<{
  claimType: string
  re: RegExp
  requires?: (facts: GroundingFacts) => boolean
  reason: string
}> = [
  {
    claimType: "anonymous_reporting",
    // Do not treat "not anonymous" / "non-anonymous" as an anonymity promise.
    re: /(?<!not\s)(?<!non-)(?<!non\s)\banonymous(?:ly)?\b/i,
    requires: (f) => f.allowsAnonymousReporting === true,
    reason: "Anonymity promised without an authorized anonymous tip path",
  },
  {
    claimType: "non_anonymous_reporting",
    re: /\b(?:not anonymous|non[- ]anonymous|is not anonymous|tip(?:s)? (?:line )?is not anonymous)\b/i,
    requires: (f) => f.allowsNonAnonymousStatement === true,
    reason: "Tip line described as not anonymous without an explicit non-anonymous authorization",
  },
  {
    claimType: "confidential_reporting",
    re: /\bconfidential(?:ly)?\b/i,
    requires: (f) => f.allowsConfidentialReporting === true,
    reason: "Confidentiality promised without authorization",
  },
  {
    claimType: "guarantee_of_safety",
    re: /\b(you are safe|guarantee(?:s|d)? (?:your )?safety|no (?:danger|risk) to (?:the )?public)\b/i,
    requires: (f) => f.allowsSafetyGuarantee === true,
    reason: "Unauthorized safety guarantee",
  },
  {
    claimType: "no_ongoing_threat",
    re: /\b(no (?:ongoing|continuing) threat|threat has (?:ended|passed)|there is no threat)\b/i,
    requires: (f) => f.allowsNoOngoingThreat === true,
    reason: "Unauthorized 'no ongoing threat' claim",
  },
  {
    claimType: "confirmed_suspect",
    // Ordinary "the suspect was last seen…" is valid PIO language when a suspect description
    // is supplied. Only flag identification / confirmation claims.
    re: /\b(suspect (?:is|was) identified|confirmed suspect|the suspect (?:has been|was) (?:identified|named|arrested)|identity of the suspect)\b/i,
    requires: (f) => f.hasConfirmedSuspect === true,
    reason: "Confirmed suspect language without confirmed suspect facts",
  },
  {
    claimType: "agency_commitment",
    // Do not treat ordinary procedural "we will continue to investigate" as a commitment.
    re: /\b(we promise to|guarantee that we|committed to ensuring|we guarantee)\b/i,
    requires: (f) => f.allowsAgencyCommitment === true,
    reason: "Unauthorized agency commitment",
  },
  {
    claimType: "investigation_outcome",
    re: /\b(case (?:is |was )?closed|arrested the suspect|solved the)\b/i,
    requires: (f) => f.allowsInvestigationOutcome === true,
    reason: "Unauthorized investigation outcome",
  },
  {
    claimType: "reason_for_withholding",
    re: /\b(to protect (?:their|his|her) identity|because of privacy|due to privacy laws)\b/i,
    requires: (f) => f.allowsWithholdingReason === true,
    reason: "Invented reason for withholding information",
  },
  {
    claimType: "unauthorized_public_action",
    // Also catches the list form: "report any thefts or suspicious activity to …".
    re: /\b((?:report|notice|see|observe|witness) (?:any )?suspicious activity|(?:or|and) (?:any )?(?:other )?suspicious (?:activity|behavior)|remain vigilant|lock your doors|shelter in place)\b/i,
    requires: (f) => f.allowsPublicActionAsk === true,
    reason: "Public action request not authorized by supplied facts",
  },
]

export type GroundingFacts = {
  allowsAnonymousReporting?: boolean
  /** Explicit tipLineIsAnonymous === false authorizes clarifying that tips are not anonymous. */
  allowsNonAnonymousStatement?: boolean
  allowsConfidentialReporting?: boolean
  allowsSafetyGuarantee?: boolean
  allowsNoOngoingThreat?: boolean
  hasConfirmedSuspect?: boolean
  allowsAgencyCommitment?: boolean
  allowsInvestigationOutcome?: boolean
  allowsWithholdingReason?: boolean
  allowsPublicActionAsk?: boolean
}

/** Three-state tip anonymity used by prompts and grounding. */
export type TipLineAnonymity = "anonymous" | "non_anonymous" | "unspecified"

export function resolveTipLineAnonymity(opts: {
  tipLine?: string | null
  tipLineIsAnonymous?: boolean | null
}): TipLineAnonymity {
  if (opts.tipLineIsAnonymous === true) return "anonymous"
  if (opts.tipLineIsAnonymous === false) return "non_anonymous"
  const tip = opts.tipLine?.trim() || ""
  // Tip string itself may explicitly assert anonymity when the flag is unset.
  if (tip && /\banonymous\b/i.test(tip)) return "anonymous"
  return "unspecified"
}

export function findUnauthorizedClaims(
  text: string,
  facts: GroundingFacts
): GroundingViolation[] {
  const violations: GroundingViolation[] = []
  for (const rule of CLAIM_PATTERNS) {
    const m = text.match(rule.re)
    if (!m) continue
    const allowed = rule.requires ? rule.requires(facts) : false
    if (!allowed) {
      violations.push({
        claimType: rule.claimType,
        matched: m[0],
        reason: rule.reason,
      })
    }
  }
  return violations
}

/** Tip-line grounding: anonymity statements require an explicit three-state authorization. */
export function groundingFactsFromTipLine(opts: {
  tipLine?: string | null
  tipLineIsAnonymous?: boolean | null
  allowsPublicActionAsk?: boolean
  hasConfirmedSuspect?: boolean
  allowsInvestigationOutcome?: boolean
}): GroundingFacts {
  const anonymity = resolveTipLineAnonymity(opts)
  return {
    allowsAnonymousReporting: anonymity === "anonymous",
    allowsNonAnonymousStatement: anonymity === "non_anonymous",
    allowsConfidentialReporting: false,
    allowsSafetyGuarantee: false,
    allowsNoOngoingThreat: false,
    hasConfirmedSuspect: opts.hasConfirmedSuspect === true,
    allowsAgencyCommitment: false,
    allowsInvestigationOutcome: opts.allowsInvestigationOutcome === true,
    allowsWithholdingReason: false,
    allowsPublicActionAsk: opts.allowsPublicActionAsk === true,
  }
}

export type GroundingPayloadLike = {
  tipLine?: string | null
  tipLineIsAnonymous?: boolean | null
  requestFootage?: boolean
  whatToLookFor?: string | null
  incidentSummary?: string | null
  resolutionText?: string | null
  investigationOngoing?: boolean
  persons?: { name?: string; isMinor?: boolean; description?: string }[] | null
  arrests?: { name?: string; details?: string }[] | null
}

/**
 * Derive grounding authorizations from the agency-supplied press payload.
 * Missing optional fields stay unauthorized — they are not treated as inaccuracies.
 */
export function groundingFactsFromPayload(payload: GroundingPayloadLike): GroundingFacts {
  const arrests = Array.isArray(payload.arrests) ? payload.arrests : []
  const persons = Array.isArray(payload.persons) ? payload.persons : []
  const hasNamedArrest = arrests.some((a) => Boolean(a?.name?.trim()))
  const hasNamedAdultPerson = persons.some(
    (p) => Boolean(p?.name?.trim()) && p?.isMinor !== true
  )
  const tip = payload.tipLine?.trim() || ""
  // The agency's own notes can authorize the specific ask they state (e.g. "stay vigilant",
  // "shelter in place"). A plain "report thefts" does NOT authorize "report suspicious activity".
  const summaryAuthorizesAsk = /\b(?:suspicious activity|vigilan\w*|shelter in place|lock your doors)/i.test(
    payload.incidentSummary || ""
  )
  const publicAskAuthorized =
    Boolean(tip) ||
    payload.requestFootage === true ||
    Boolean(payload.whatToLookFor?.trim()) ||
    summaryAuthorizesAsk
  const resolution = payload.resolutionText?.trim() || ""
  const outcomeAuthorized =
    Boolean(resolution) ||
    (payload.investigationOngoing === false && hasNamedArrest)

  return groundingFactsFromTipLine({
    tipLine: payload.tipLine,
    tipLineIsAnonymous: payload.tipLineIsAnonymous,
    allowsPublicActionAsk: publicAskAuthorized,
    hasConfirmedSuspect: hasNamedArrest || hasNamedAdultPerson,
    allowsInvestigationOutcome: outcomeAuthorized,
  })
}

const CLAIM_NEUTRALIZERS: Array<{ claimType: string; re: RegExp; replace: string }> = [
  {
    claimType: "anonymous_reporting",
    re: /\s*(?:,?\s*)?(?:tips?\s+)?(?:may be|can be|are)\s+submitted\s+anonymously\b/gi,
    replace: "",
  },
  {
    claimType: "anonymous_reporting",
    re: /\banonymously\b/gi,
    replace: "",
  },
  {
    claimType: "anonymous_reporting",
    re: /\banonymous(?:ly)?\b/gi,
    replace: "",
  },
  {
    claimType: "non_anonymous_reporting",
    re: /\b(?:not anonymous|non[- ]anonymous|is not anonymous|tip(?:s)? (?:line )?is not anonymous)\b/gi,
    replace: "",
  },
  {
    claimType: "confidential_reporting",
    re: /\bconfidential(?:ly)?\b/gi,
    replace: "",
  },
  {
    claimType: "guarantee_of_safety",
    re: /\b(you are safe|guarantee(?:s|d)? (?:your )?safety|no (?:danger|risk) to (?:the )?public)\b/gi,
    replace: "",
  },
  {
    claimType: "no_ongoing_threat",
    re: /\b(no (?:ongoing|continuing) threat|threat has (?:ended|passed)|there is no threat)\b/gi,
    replace: "",
  },
  {
    // "report any thefts or suspicious activity to …" → "report any thefts to …"
    claimType: "unauthorized_public_action",
    re: /\s*(?:,\s*)?\b(?:or|and) (?:any )?(?:other )?suspicious (?:activity|behavior)\b/gi,
    replace: "",
  },
  {
    // "report suspicious activity or thefts to …" → "report thefts to …" (keeps the sentence whole).
    claimType: "unauthorized_public_action",
    re: /\b(report(?:ing)?) (?:any )?suspicious activity\s*(?:,\s*(?:or|and)\s+|,\s*|\s+(?:or|and)\s+)/gi,
    replace: "$1 ",
  },
  {
    // "If you notice any suspicious activity or experience a theft, …" → "If you experience a theft, …"
    claimType: "unauthorized_public_action",
    re: /\b(?:notice|see|observe|witness)\s+(?:any\s+)?suspicious activity\s*(?:,\s*)?(?:or|and)\s+/gi,
    replace: "",
  },
  {
    claimType: "unauthorized_public_action",
    re: /\b((?:report|notice|see|observe|witness) (?:any )?suspicious activity|remain vigilant|lock your doors|shelter in place)\b/gi,
    replace: "",
  },
  {
    claimType: "agency_commitment",
    // Whole-text fallback only (sentences are normally dropped): absorb the copula so the
    // result stays grammatical ("is committed to ensuring" → "is ensuring" is avoided).
    re: /\b(?:(?:is|are|remains?)\s+)?(?:we promise to|guarantee that we|committed to ensuring|we guarantee)\b/gi,
    replace: "",
  },
  {
    claimType: "confirmed_suspect",
    re: /\b(suspect (?:is|was) identified|confirmed suspect|the suspect (?:has been|was) (?:identified|named|arrested)|identity of the suspect)\b/gi,
    replace: "a suspect described by investigators",
  },
  {
    claimType: "investigation_outcome",
    re: /\b(case (?:is |was )?closed|arrested the suspect|solved the)\b/gi,
    replace: "the investigation continues regarding",
  },
  {
    claimType: "reason_for_withholding",
    re: /\b(to protect (?:their|his|her) identity|because of privacy|due to privacy laws)\b/gi,
    replace: "",
  },
]

function tidySanitizedText(text: string): string {
  return text
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\(\s*\)/g, "")
    .replace(/\s+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

const CONTACT_DETAIL_RE = /(?:\d{3}[-.\s)]+\d{3,4}|\d{3}[-.]\d{4}|https?:\/\/|www\.|@[A-Za-z0-9-]+\.)/

/**
 * True when removing a phrase left a sentence that no longer reads as a sentence
 * (empty, starts mid-clause, or ends on a dangling function word).
 */
export function isBrokenSentenceFragment(sentence: string): boolean {
  const s = sentence.trim()
  if (!/[A-Za-z0-9]/.test(s)) return true
  if (/^[a-z]/.test(s)) return true
  if (/^(?:or|and|but|to|of|for|with|at|in|on|by|so)\b/i.test(s)) return true
  if (/(?:^|\s)(?:the|a|an|to|or|and|of|for|with|at|in|on|by)\s*[.!?]*$/i.test(s)) return true
  if (s.replace(/[^A-Za-z0-9\s]/g, " ").split(/\s+/).filter(Boolean).length < 3) return true
  return false
}

function capitalizeFirst(s: string): string {
  return s.replace(/^(\W*)([a-z])/, (_m, lead: string, ch: string) => `${lead}${ch.toUpperCase()}`)
}

/** Split a line into sentences while keeping terminal punctuation attached. */
const ABBREVIATION_END_RE =
  /(?:\b(?:Mr|Mrs|Ms|Dr|St|Ave|Blvd|Rd|Sgt|Lt|Capt|Det|Ofc|Cpl|vs|No|Inc|Jr|Sr)|\b[A-Z])\.$/

export function splitSentences(line: string): string[] {
  const raw = line.split(/(?<=[.!?]["”’')\]]?)\s+(?=["“‘(]?[A-Z0-9])/)
  const merged: string[] = []
  for (const piece of raw) {
    const prev = merged[merged.length - 1]
    if (prev !== undefined && ABBREVIATION_END_RE.test(prev)) merged[merged.length - 1] = `${prev} ${piece}`
    else merged.push(piece)
  }
  return merged.map((s) => s.trim()).filter(Boolean)
}

/**
 * Strip or neutralize unauthorized claim phrases so a usable draft can be returned.
 * Works sentence-by-sentence so a removed phrase never leaves a broken fragment such as
 * "…to prevent theft. or thefts to the non-emergency line." (broken sentences are repaired or dropped).
 * Returns the cleaned text and which claim types were neutralized.
 */
export function neutralizeUnauthorizedClaims(
  text: string,
  facts: GroundingFacts
): { text: string; neutralized: string[] } {
  const violations = findUnauthorizedClaims(text, facts)
  if (!violations.length) return { text, neutralized: [] }

  const neutralized: string[] = []
  const lines = text.split("\n").map((line) => {
    if (!line.trim()) return line
    const sentences = splitSentences(line)
    const out: string[] = []
    for (const sentence of sentences) {
      const sentenceViolations = findUnauthorizedClaims(sentence, facts)
      if (!sentenceViolations.length) {
        out.push(sentence)
        continue
      }
      // Commitment filler ("The department is committed to ensuring a thorough investigation")
      // cannot be repaired by phrase substitution without producing ungrammatical copy, so the
      // whole unauthorized sentence is dropped.
      if (sentenceViolations.some((v) => v.claimType === "agency_commitment")) {
        if (!neutralized.includes("agency_commitment")) neutralized.push("agency_commitment")
        continue
      }
      let next = sentence
      for (const v of sentenceViolations) {
        for (const rule of CLAIM_NEUTRALIZERS) {
          if (rule.claimType !== v.claimType) continue
          next = next.replace(rule.re, rule.replace)
          if (!neutralized.includes(v.claimType)) neutralized.push(v.claimType)
        }
      }
      let cleaned = tidySanitizedText(next)
      if (isBrokenSentenceFragment(cleaned)) {
        // "or thefts to the non-emergency line 909-…" → keep the actionable contact detail.
        const stripped = capitalizeFirst(cleaned.replace(/^(?:or|and|but)\s+/i, ""))
        if (CONTACT_DETAIL_RE.test(stripped) && !isBrokenSentenceFragment(stripped)) cleaned = stripped
        else continue
      }
      out.push(cleaned)
    }
    return out.join(" ")
  })
  const rejoined = lines.join("\n")
  // Never blank a field entirely: fall back to whole-text phrase removal if every sentence was dropped.
  if (!rejoined.replace(/\s+/g, "")) {
    let next = text
    for (const v of violations) {
      for (const rule of CLAIM_NEUTRALIZERS) {
        if (rule.claimType === v.claimType) next = next.replace(rule.re, rule.replace)
      }
    }
    return { text: tidySanitizedText(next), neutralized }
  }
  return { text: tidySanitizedText(rejoined), neutralized }
}
