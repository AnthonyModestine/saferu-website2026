/**
 * Review notes shown to the public information officer ("Draft ready, review notes").
 *
 * Notes written by a model can be unintelligible (they leak internal vocabulary such as fact IDs or
 * "Call 2") or inaccurate (they claim a change the final copy does not show). A PIO acts on these
 * notes, so anything we cannot stand behind is dropped. Notes produced by our own deterministic
 * checks are accurate by construction and must NOT be passed through this filter.
 */

const INTERNAL_JARGON_RE =
  /\bfact[-_\s]?ids?\b|\bused[-_\s]?fact[-_\s]?ids?\b|\bfact[-\s]?\d+\b|\[\s*F\d+\s*\]|\bF\d{1,2}\b|\bcall\s*[1-4]\b|\bschema\b|\bjson\b|\bfinal[-_\s]?package\b|\bquality[-\s]gate\b|\bstructured[-\s]output\b|\bsystem prompt\b|\bpublication[-_\s]?facts\b|\bnormaliz(?:ed|ation)\b/i

const REMOVAL_RE = /\b(?:removed|deleted|dropped|omitted|stripped|took out)\b/i
const ADDITION_RE = /\b(?:added|inserted|restored|appended)\b/i
// Double quotes only: single quotes and ’ are apostrophes in ordinary prose.
const QUOTED_RE = /[“"]([^“”"]{3,120})[”"]/g

function squash(value: string): string {
  return value.replace(/\s+/g, " ").trim()
}

function key(value: string): string {
  return squash(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

function quotedSegments(note: string): string[] {
  const found: string[] = []
  for (const match of note.matchAll(QUOTED_RE)) {
    const segment = squash(match[1] || "")
    if (segment.length >= 3) found.push(segment)
  }
  return found
}

/** True when the note is made of internal vocabulary a PIO cannot interpret. */
export function isUnintelligibleNote(note: string): boolean {
  const text = squash(note)
  if (text.length < 8) return true
  if (INTERNAL_JARGON_RE.test(text)) return true
  // Looks like serialized data, not a sentence.
  if (/^[\[{]/.test(text) || (text.match(/[{}[\]]/g)?.length ?? 0) > 3) return true
  return false
}

/**
 * True when the note claims a change the final copy contradicts: it says text was removed but that
 * exact quoted text is still present, or says text was added but it is not present.
 */
export function isInaccurateNote(note: string, publicText: string): boolean {
  const text = squash(note)
  const haystack = squash(publicText).toLowerCase()
  const quotes = quotedSegments(text)
  if (!quotes.length || !haystack) return false
  if (REMOVAL_RE.test(text) && !ADDITION_RE.test(text)) {
    return quotes.some((q) => haystack.includes(q.toLowerCase()))
  }
  if (ADDITION_RE.test(text) && !REMOVAL_RE.test(text)) {
    return quotes.some((q) => !haystack.includes(q.toLowerCase()))
  }
  return false
}

/**
 * Keep only intelligible, non-contradicted, unique notes (original order and wording preserved).
 * `publicText` is the final public copy the notes describe.
 */
export function sanitizeReviewNotes(notes: ReadonlyArray<string | null | undefined>, publicText: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of notes) {
    const note = squash(String(raw ?? ""))
    if (!note || note.length > 400) continue
    if (isUnintelligibleNote(note)) continue
    if (isInaccurateNote(note, publicText)) continue
    const k = key(note)
    if (!k || seen.has(k)) continue
    seen.add(k)
    out.push(note)
  }
  return out
}
