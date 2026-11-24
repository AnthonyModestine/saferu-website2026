/**
 * Keep only constraints that matter for safety accuracy or were customer-requested.
 * Decorative layout hints and extra on-image text instructions are excluded.
 */

const EXTRA_GENERATED_TEXT_RE =
  /\b(speech bubble|phone[- ]?screen|screen (?:text|message|alert)|displayed text|text on (?:the )?phone|pop-?up|'scam' alert|"scam" alert|scam alert displayed|urgent request for payment|pay with gift card now)\b/i

const QUOTED_PHONE_TEXT_RE = /['"]([^'"]{3,80})['"]/

const DECORATIVE_ONLY_RE =
  /\b(friendly[, ]*family|family-oriented style|modern style|clean style|hand holding gift cards|holding gift cards|colorful)\b/i

const ESSENTIAL_SAFETY_RE =
  /\b(airbag|rear-facing|harness|car seat|detector|never|do not|don't|incorrect|unsafe|mislead|odorless|invisible|back seat|front seat|gift card.*(?:never|not)|official payment|accuracy|accurately)\b/i

/** True when a visual idea asks for unapproved on-device / bubble copy. */
export function requestsUnapprovedOnImageText(text: string): boolean {
  const t = text.trim()
  if (!t) return false
  if (EXTRA_GENERATED_TEXT_RE.test(t)) return true
  // Quoted scam-demand copy on a phone/UI is also unapproved unless it matches approved headline/message (checked by caller).
  if (/\b(phone|screen|pop-?up|bubble)\b/i.test(t) && QUOTED_PHONE_TEXT_RE.test(t)) return true
  return false
}

/**
 * Scrub research visual concepts that conflict with lean-image approved-copy rules.
 * Prefer a concise visual representation when exact extra wording was not approved.
 */
export function scrubVisualIdeaForApprovedCopy(
  visualIdea: string,
  opts?: { approvedHeadline?: string; approvedMessage?: string }
): string {
  const idea = (visualIdea || "").trim()
  if (!idea) return ""
  if (!requestsUnapprovedOnImageText(idea)) return idea

  const headline = (opts?.approvedHeadline || "").trim()
  const message = (opts?.approvedMessage || "").trim()
  // Keep the idea if its only quoted text is already approved copy.
  const quoted = idea.match(QUOTED_PHONE_TEXT_RE)?.[1]?.trim() || ""
  if (
    quoted &&
    (quoted === headline ||
      quoted === message ||
      message.toLowerCase().includes(quoted.toLowerCase()) ||
      headline.toLowerCase().includes(quoted.toLowerCase()))
  ) {
    return idea
  }

  // Concise representation without instructing exact unapproved phone-screen wording.
  return idea
    .replace(QUOTED_PHONE_TEXT_RE, "a concise warning indicator")
    .replace(
      /\b(text on (?:the )?phone(?: screen)?|phone[- ]?screen (?:text|message)|pop-?up(?: text)?|speech bubble)[^,.;]*/gi,
      "a clear visual warning on the phone"
    )
    .replace(/\s{2,}/g, " ")
    .trim()
}

/**
 * Filter research/frozen visual details down to essential safety accuracy items.
 * Customer visual notes are always retained when provided.
 */
export function filterEssentialSafetyConstraints(
  details: string[] | undefined,
  opts?: { customerVisualNotes?: string; max?: number }
): string[] {
  const max = opts?.max ?? 3
  const notes = (opts?.customerVisualNotes || "").trim()
  const out: string[] = []

  if (notes) out.push(notes)

  for (const raw of details || []) {
    const d = raw.trim()
    if (!d) continue
    if (EXTRA_GENERATED_TEXT_RE.test(d)) continue
    if (DECORATIVE_ONLY_RE.test(d) && !ESSENTIAL_SAFETY_RE.test(d)) continue
    if (!ESSENTIAL_SAFETY_RE.test(d)) continue
    if (out.some((x) => x.toLowerCase() === d.toLowerCase())) continue
    out.push(d)
    if (out.length >= max) break
  }

  return out
}
