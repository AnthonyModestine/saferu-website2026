/**
 * Customer requests about tone and wording (not just the picture).
 * Graphic Studio must follow these when writing and revising on-graphic copy.
 */

export const CUSTOMER_WORDING_RULE = `CUSTOMER INSTRUCTIONS ABOUT THE WORDS
Notes are not picture-only. If the customer asks for a tone, a season, or specific wording — for example "make the words festive for the holiday season" — the headline and on-graphic message must follow that request.
Keep the safety fact and the action accurate. A festive holiday line is allowed when they asked for it.
Do not flatten that request into a plain official slogan, and do not ignore it because it is not a drawing instruction.`

/** True when an edit is about the lettering, not only the scene. */
export function editAsksForWording(request: string): boolean {
  const text = request.trim()
  if (text.length < 4) return false
  const mentionsWording =
    /\b(words?|wording|headline|message|copy|text|lettering|title|phrasing|verbiage|tone)\b/i.test(
      text
    )
  const visualOnly =
    /\b(background|scene|picture|image|photo|illustration|flame|pan|logo)\b/i.test(text) &&
    !mentionsWording
  if (visualOnly) return false
  if (mentionsWording) return true
  return (
    /\b(festive|holiday|christmas|hanukkah|kwanzaa)\b/i.test(text) &&
    /\b(say|sound|write|written|read)\b/i.test(text)
  )
}
