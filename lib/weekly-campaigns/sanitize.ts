/**
 * Sanitize render / OpenAI errors for admin UI — strip keys, URLs with tokens, stack noise.
 */
export function sanitizeCampaignError(raw: unknown, fallback = "Graphic generation failed"): string {
  let text =
    raw instanceof Error
      ? raw.message
      : typeof raw === "string"
        ? raw
        : fallback

  text = text
    .replace(/sk-[a-zA-Z0-9_-]+/g, "[redacted]")
    .replace(/Bearer\s+[^\s]+/gi, "Bearer [redacted]")
    .replace(/api[_-]?key[=:]\s*[^\s&,}]+/gi, "api_key=[redacted]")
    .replace(/https?:\/\/[^\s]+/gi, (url) => {
      try {
        const u = new URL(url)
        u.search = ""
        u.hash = ""
        return u.toString()
      } catch {
        return "[url]"
      }
    })
    .replace(/\s+/g, " ")
    .trim()

  if (!text) return fallback
  if (text.length > 280) return `${text.slice(0, 277)}…`
  return text
}
