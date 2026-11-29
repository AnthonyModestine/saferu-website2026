/**
 * Programmatic approved-text comparison for Graphic Studio QA.
 * Separates confirmed mismatch from uncertain recognition.
 */

export type TextFidelityStatus =
  | "match"
  | "mismatch"
  | "missing"
  | "unreadable"
  | "uncertain"

export type TextFidelityCompareResult = {
  headlineStatus: TextFidelityStatus
  messageStatus: TextFidelityStatus
  headlineNormalizedExpected: string
  messageNormalizedExpected: string
  headlineNormalizedExtracted: string | null
  messageNormalizedExtracted: string | null
}

/** Collapse whitespace / smart quotes for tolerant comparison. */
export function normalizeApprovedText(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
}

const MEANING_WORDS_RE =
  /\b(don't|dont|do not|never|not|no|always|must|must not|cannot|can't|avoid|stop|leave|install|call|hang up)\b/gi

/** Extract meaning-bearing tokens that punctuation stripping must not erase. */
export function meaningKeywords(s: string): string[] {
  const n = normalizeApprovedText(s)
  return [...n.matchAll(MEANING_WORDS_RE)].map((m) => m[0])
}

/**
 * Minor punctuation/case-only differences are ignored for meaning match.
 * Meaning-changing punctuation or dropped negation words are NOT equal
 * (e.g. "Don't pay" vs "Pay", or missing "never").
 */
export function meaningEqual(a: string, b: string): boolean {
  const strip = (x: string) =>
    normalizeApprovedText(x).replace(/[.,;:!?—–\-'"()]/g, "").replace(/\s+/g, " ").trim()
  if (strip(a) !== strip(b)) return false
  const ka = meaningKeywords(a).sort().join("|")
  const kb = meaningKeywords(b).sort().join("|")
  return ka === kb
}

export function compareExtractedText(opts: {
  expectedHeadline: string
  expectedMessage: string
  extractedHeadline?: string | null
  extractedMessage?: string | null
  headlineConfidence?: "high" | "medium" | "low" | null
  messageConfidence?: "high" | "medium" | "low" | null
}): TextFidelityCompareResult {
  const headlineNormalizedExpected = normalizeApprovedText(opts.expectedHeadline)
  const messageNormalizedExpected = normalizeApprovedText(opts.expectedMessage)

  const hRaw = opts.extractedHeadline?.trim() || null
  const mRaw = opts.extractedMessage?.trim() || null

  const headlineStatus = classifyOne(hRaw, opts.expectedHeadline, opts.headlineConfidence)
  const messageStatus = classifyOne(mRaw, opts.expectedMessage, opts.messageConfidence)

  return {
    headlineStatus,
    messageStatus,
    headlineNormalizedExpected,
    messageNormalizedExpected,
    headlineNormalizedExtracted: hRaw ? normalizeApprovedText(hRaw) : null,
    messageNormalizedExtracted: mRaw ? normalizeApprovedText(mRaw) : null,
  }
}

function classifyOne(
  extracted: string | null,
  expected: string,
  confidence?: "high" | "medium" | "low" | null
): TextFidelityStatus {
  if (!extracted) return "missing"
  if (confidence === "low") return "uncertain"
  if (/^[.\-_\s□■?]+$/.test(extracted) || extracted.length < 2) return "unreadable"
  if (meaningEqual(extracted, expected)) return "match"
  if (confidence === "medium" && !meaningEqual(extracted, expected)) return "uncertain"
  return "mismatch"
}

// ---------------------------------------------------------------------------
// Calibrated word-level comparison (production policy)
// ---------------------------------------------------------------------------
//
// The QA model reads the finished graphic back as free text. That read-back
// differs from the approved copy in harmless ways all the time: bullets become
// "•" or "-" or vanish, line breaks become spaces, curly quotes, "&" vs "and".
// None of that is a text defect. What IS a defect: a changed/dropped negation,
// changed numbers (phone, "911"), swapped words, or a real misspelling.

export type TextDiffSeverity =
  /** Identical after formatting normalization (bullets, line breaks, punctuation, case). */
  | "none"
  /** Inflection-only or one dropped/added filler word in a long message. Note only. */
  | "minor"
  /** One or two near-miss misspellings, no changed words. Worth one auto-revise. */
  | "spelling"
  /** Several typos or a few wrong/missing words. Not meaning-critical. */
  | "moderate"
  /** Changed negation / number / key action word, or most of the copy is wrong. */
  | "material"

export type TextDiffResult = {
  severity: TextDiffSeverity
  expectedTokens: string[]
  extractedTokens: string[]
  /** Expected words absent from the read-back (after alignment). */
  missingWords: string[]
  /** Read-back words not in the approved copy. */
  addedWords: string[]
  /** [expected, read] near-miss spellings. */
  typos: Array<[string, string]>
  /** Meaning-critical tokens that changed (negations, digits, key action words). */
  criticalChanges: string[]
  /** 0..1 share of expected words reproduced exactly. */
  similarity: number
}

const CONTRACTIONS: Array<[RegExp, string]> = [
  [/\bcan'?t\b/g, "can not"],
  [/\bcannot\b/g, "can not"],
  [/\bwon'?t\b/g, "will not"],
  [/\b(do|does|did|is|are|was|were|should|would|could|has|have|had)n'?t\b/g, "$1 not"],
  [/\bain'?t\b/g, "is not"],
]

/**
 * Words whose change flips or removes safety meaning. Digits are handled separately.
 * Kept deliberately small — everything else is judged by overall similarity.
 */
const CRITICAL_WORDS = new Set([
  "not",
  "no",
  "never",
  "always",
  "must",
  "avoid",
  "stop",
  "leave",
  "only",
  "without",
  "unless",
  "before",
  "after",
  "all",
  "every",
])

/**
 * Format-agnostic token stream. Ignores: bullets / list markers, line breaks,
 * repeated whitespace, case, punctuation, curly quotes, emoji, "&" vs "and".
 */
export function fidelityTokens(s: string): string[] {
  if (!s) return []
  let t = s
    .normalize("NFKC")
    .replace(/[\u2018\u2019\u201B`]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    // list markers at the start of a line: bullets, dashes, check marks, "1." / "2)"
    .replace(/^[ \t]*(?:[•·▪▫●○◦■□✓✔✗✘☑☐►▶→*+\u2013\u2014-]+|\d{1,2}[.)])[ \t]+/gm, " ")
    .toLowerCase()
    .replace(/&/g, " and ")
  for (const [re, rep] of CONTRACTIONS) t = t.replace(re, rep)
  t = t
    .replace(/['"]/g, "")
    .replace(/[\u2013\u2014\-/]/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
  return t ? t.split(" ") : []
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  const m = a.length
  const n = b.length
  if (!m) return n
  if (!n) return m
  let prev = Array.from({ length: n + 1 }, (_, i) => i)
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      )
    }
    prev = cur
  }
  return prev[n]
}

const DIGIT_RE = /\d/
const INFLECTION_SUFFIXES = new Set(["s", "es", "d", "ed", "ing", "er", "ers", "ly", "y"])

type TokenRelation = "same" | "inflection" | "typo" | "different"

function relate(expected: string, read: string): TokenRelation {
  if (expected === read) return "same"
  if (DIGIT_RE.test(expected) || DIGIT_RE.test(read)) return "different"
  // Two different meaning-critical words are never "near" (no/not, before/after).
  if (CRITICAL_WORDS.has(expected) && CRITICAL_WORDS.has(read)) return "different"
  const shorter = expected.length <= read.length ? expected : read
  const longer = shorter === expected ? read : expected
  if (
    shorter.length >= 3 &&
    longer.startsWith(shorter) &&
    INFLECTION_SUFFIXES.has(longer.slice(shorter.length))
  ) {
    return "inflection" // lock / locks / locked / locking
  }
  if (Math.min(expected.length, read.length) < 4) return "different"
  const d = levenshtein(expected, read)
  const limit = Math.max(expected.length, read.length) >= 8 ? 2 : 1
  return d <= limit ? "typo" : "different"
}

const SUB_COST: Record<TokenRelation, number> = {
  same: 0,
  inflection: 0.2,
  typo: 0.45,
  different: 1,
}

/**
 * Compare approved copy to the on-graphic read-back, ignoring formatting.
 * Pure and deterministic; safe to unit test without any provider.
 */
export function diffApprovedText(expected: string, extracted: string): TextDiffResult {
  const e = fidelityTokens(expected)
  const x = fidelityTokens(extracted)
  const empty: TextDiffResult = {
    severity: "none",
    expectedTokens: e,
    extractedTokens: x,
    missingWords: [],
    addedWords: [],
    typos: [],
    criticalChanges: [],
    similarity: 1,
  }
  if (!e.length && !x.length) return empty
  if (e.join(" ") === x.join(" ")) return empty

  // Weighted word-level edit distance with backtrace.
  const n = e.length
  const m = x.length
  const cost: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
  const back: Array<Array<"diag" | "up" | "left">> = Array.from({ length: n + 1 }, () =>
    new Array(m + 1).fill("diag")
  )
  for (let i = 1; i <= n; i++) {
    cost[i][0] = i
    back[i][0] = "up"
  }
  for (let j = 1; j <= m; j++) {
    cost[0][j] = j
    back[0][j] = "left"
  }
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const sub = cost[i - 1][j - 1] + SUB_COST[relate(e[i - 1], x[j - 1])]
      const del = cost[i - 1][j] + 1
      const ins = cost[i][j - 1] + 1
      const best = Math.min(sub, del, ins)
      cost[i][j] = best
      back[i][j] = best === sub ? "diag" : best === del ? "up" : "left"
    }
  }

  const missingWords: string[] = []
  const addedWords: string[] = []
  const typos: Array<[string, string]> = []
  const criticalChanges: string[] = []
  let exact = 0
  let inflections = 0
  let hardSubs = 0
  let deletions = 0
  let insertions = 0
  let i = n
  let j = m
  while (i > 0 || j > 0) {
    const step = i === 0 ? "left" : j === 0 ? "up" : back[i][j]
    if (step === "diag") {
      const rel = relate(e[i - 1], x[j - 1])
      if (rel === "same") exact += 1
      else if (rel === "inflection") inflections += 1
      else if (rel === "typo") typos.push([e[i - 1], x[j - 1]])
      else {
        hardSubs += 1
        missingWords.push(e[i - 1])
        addedWords.push(x[j - 1])
        if (DIGIT_RE.test(e[i - 1]) || DIGIT_RE.test(x[j - 1])) {
          criticalChanges.push(`${e[i - 1]} → ${x[j - 1]}`)
        } else if (CRITICAL_WORDS.has(e[i - 1]) || CRITICAL_WORDS.has(x[j - 1])) {
          criticalChanges.push(`${e[i - 1]} → ${x[j - 1]}`)
        }
      }
      i -= 1
      j -= 1
    } else if (step === "up") {
      deletions += 1
      missingWords.push(e[i - 1])
      if (DIGIT_RE.test(e[i - 1]) || CRITICAL_WORDS.has(e[i - 1])) {
        criticalChanges.push(`${e[i - 1]} → (missing)`)
      }
      i -= 1
    } else {
      insertions += 1
      addedWords.push(x[j - 1])
      if (DIGIT_RE.test(x[j - 1]) || x[j - 1] === "not" || x[j - 1] === "never" || x[j - 1] === "no") {
        criticalChanges.push(`(added) → ${x[j - 1]}`)
      }
      j -= 1
    }
  }
  missingWords.reverse()
  addedWords.reverse()
  typos.reverse()
  criticalChanges.reverse()

  const similarity = n ? exact / n : 0
  const hardCount = hardSubs + deletions + insertions
  const base = Math.max(n, 1)

  let severity: TextDiffSeverity
  if (criticalChanges.length > 0) {
    severity = "material"
  } else if (hardCount === 0 && typos.length === 0) {
    severity = inflections > 0 ? "minor" : "none"
  } else if (hardCount === 0) {
    severity = typos.length <= 2 ? "spelling" : "moderate"
  } else if (hardCount === 1 && deletions + insertions === 1 && n >= 8 && typos.length === 0) {
    severity = "minor" // one filler word dropped/added in a long message (a swapped word is not minor)
  } else if (hardCount / base <= 0.25) {
    severity = "moderate"
  } else {
    severity = "material"
  }

  return {
    severity,
    expectedTokens: e,
    extractedTokens: x,
    missingWords,
    addedWords,
    typos,
    criticalChanges,
    similarity,
  }
}

/** Order for picking the worst of several diffs. */
export const TEXT_DIFF_RANK: Record<TextDiffSeverity, number> = {
  none: 0,
  minor: 1,
  spelling: 2,
  moderate: 3,
  material: 4,
}

/** Critical only when mismatch/missing/unreadable is confirmed — not uncertain. */
export function textFidelityBlocksPublish(result: TextFidelityCompareResult): boolean {
  const bad: TextFidelityStatus[] = ["mismatch", "missing", "unreadable"]
  return bad.includes(result.headlineStatus) || bad.includes(result.messageStatus)
}

export function textFidelityNeedsHumanReview(result: TextFidelityCompareResult): boolean {
  return (
    result.headlineStatus === "uncertain" || result.messageStatus === "uncertain"
  )
}
