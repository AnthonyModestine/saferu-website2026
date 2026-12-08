/**
 * Sanitize render / OpenAI errors for Weekly Campaigns admin UI.
 * Never surface customer Graphic Studio copy (Agency Settings, not charged, etc.).
 */

const CUSTOMER_GRAPHIC_STUDIO_COPY =
  /not charged|agency settings|couldn't place your agency logo|graphic studio is (?:temporarily )?unavailable|couldn't create this right now|couldn't finish saferu's automatic quality check/i

const OPENAI_AGENCY_LOGO_DETAIL =
  /openai could not generate the graphic with your agency logo/i

function baseSanitize(raw: string, fallback: string): string {
  let text = raw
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

/**
 * Map Graphic Studio / PIO customer failures to internal Weekly Campaigns admin copy.
 */
export function formatCampaignGraphicFailure(
  reason?: string | null,
  detail?: string | null,
  fallback = "Graphic generation failed"
): string {
  const reasonKey = reason?.trim() || ""
  const detailText = detail?.trim() || ""
  const combined = `${reasonKey} ${detailText}`.trim()

  if (CUSTOMER_GRAPHIC_STUDIO_COPY.test(detailText) || CUSTOMER_GRAPHIC_STUDIO_COPY.test(combined)) {
    return campaignAdminGraphicFailureMessage(reasonKey, detailText)
  }

  if (reasonKey === "openai_error") {
    const lower = detailText.toLowerCase()
    if (lower.includes("logo") || OPENAI_AGENCY_LOGO_DETAIL.test(detailText)) {
      return "OpenAI could not finish the artwork. SaferU pastes the official logo after the image is created — use Redo image or Retry."
    }
    if (lower.includes("429") || lower.includes("rate limit")) {
      return "OpenAI is rate-limited. Wait a minute, then use Retry."
    }
    if (lower.includes("credit") || lower.includes("billing") || lower.includes("insufficient")) {
      return "OpenAI billing or quota issue on the server. Check the API key in Vercel, then Retry."
    }
    if (!detailText) {
      return "OpenAI could not generate this graphic. Use Retry or Redo image."
    }
  }

  if (
    reasonKey === "logo_missing" ||
    /saferu logo asset could not be loaded/i.test(detailText) ||
    /graphic studio did not receive the official saferu logo/i.test(detailText)
  ) {
    return "The SaferU logo file could not be loaded for branding. Redeploy or contact support if this persists."
  }

  if (reasonKey === "branding_failed" || /composite.*logo|logo paste/i.test(detailText)) {
    return "The artwork was created but SaferU could not paste the official logo. Use Redo image or Retry."
  }

  if (reasonKey === "qa_failed") {
    const cleaned = baseSanitize(detailText || "Quality inspection did not pass.", fallback)
    if (CUSTOMER_GRAPHIC_STUDIO_COPY.test(cleaned)) {
      return campaignAdminGraphicFailureMessage(reasonKey, cleaned)
    }
    return `This graphic did not pass quality inspection (${cleaned}). Use Redo image or Retry.`
  }

  if (reasonKey === "missing_api_key") {
    return "OPENAI_API_KEY is not configured on this server. Add it in Vercel and redeploy."
  }

  if (detailText) return baseSanitize(detailText, fallback)
  if (reasonKey) return baseSanitize(reasonKey.replace(/_/g, " "), fallback)
  return fallback
}

function campaignAdminGraphicFailureMessage(reason: string, detail: string): string {
  const lower = detail.toLowerCase()
  if (reason === "openai_error" && lower.includes("logo")) {
    return "OpenAI could not finish the artwork. SaferU pastes the official logo after the image is created — use Redo image or Retry."
  }
  if (lower.includes("logo")) {
    return "This graphic failed during artwork or branding. Use Redo image or Retry — SaferU pastes the official logo after OpenAI finishes the design."
  }
  return "Graphic generation failed. Use Redo image or Retry."
}

export function sanitizeCampaignError(raw: unknown, fallback = "Graphic generation failed"): string {
  if (raw instanceof Error) {
    const msg = raw.message.trim()
    if (
      CUSTOMER_GRAPHIC_STUDIO_COPY.test(msg) ||
      OPENAI_AGENCY_LOGO_DETAIL.test(msg) ||
      /agency settings|you were not charged|place your agency logo/i.test(msg)
    ) {
      return formatCampaignGraphicFailure(undefined, msg, fallback)
    }
    return baseSanitize(msg, fallback)
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim()
    if (
      CUSTOMER_GRAPHIC_STUDIO_COPY.test(trimmed) ||
      OPENAI_AGENCY_LOGO_DETAIL.test(trimmed) ||
      /agency settings|you were not charged|place your agency logo/i.test(trimmed)
    ) {
      return formatCampaignGraphicFailure(undefined, trimmed, fallback)
    }
    return baseSanitize(trimmed, fallback)
  }
  return fallback
}