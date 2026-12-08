/** Required brand hashtags on every Weekly Campaigns social caption. */
export const CAMPAIGN_REQUIRED_HASHTAGS = [
  "#SaferU",
  "#SaferNeighborhoodsTogether",
] as const

export const CAMPAIGN_CAPTION_HASHTAG_RULE = `End every social message with exactly these two hashtags (and no other hashtags): ${CAMPAIGN_REQUIRED_HASHTAGS.join(" ")}. Write the caption body with OpenAI in a local public-safety agency voice. Do not write as SaferU advertising copy. Do not invent extra hashtags.`

/**
 * Ensures a caption ends with #SaferU and #SaferNeighborhoodsTogether.
 * Idempotent — will not duplicate if already present (any casing).
 */
export function ensureCampaignCaptionHashtags(caption: string): string {
  const body = String(caption || "")
    .replace(/\s+/g, " ")
    .trim()
  if (!body) {
    return CAMPAIGN_REQUIRED_HASHTAGS.join(" ")
  }

  // Keep caption body; drop all hashtags then re-append the two required ones.
  const base = body
    .replace(/#\w+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (!base) {
    return CAMPAIGN_REQUIRED_HASHTAGS.join(" ")
  }
  return `${base} ${CAMPAIGN_REQUIRED_HASHTAGS.join(" ")}`.trim()
}

