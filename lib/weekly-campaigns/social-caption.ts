import "server-only"

import type { AiResult } from "@/lib/ai-result"
import { generateSafetySocialCaption } from "@/lib/graphic-studio/social-caption"
import {
  CAMPAIGN_CAPTION_HASHTAG_RULE,
  ensureCampaignCaptionHashtags,
} from "@/lib/weekly-campaigns/social-hashtags"

/**
 * OpenAI-generated social caption for Weekly Campaigns.
 * Always ends with #SaferU and #SaferNeighborhoodsTogether.
 * Agency voice — not SaferU marketing copy.
 */
export async function generateCampaignSocialCaption(opts: {
  topic: string
  headline: string
  message: string
  agencyName?: string
  agencyVoiceBrief?: string
}): Promise<AiResult<string>> {
  const voice = [
    opts.agencyVoiceBrief?.trim() || "",
    CAMPAIGN_CAPTION_HASHTAG_RULE,
    "Write this caption with OpenAI for a local department to paste under the graphic. Do not sound like a SaferU advertisement.",
  ]
    .filter(Boolean)
    .join("\n")

  const result = await generateSafetySocialCaption({
    topic: opts.topic,
    headline: opts.headline,
    message: opts.message,
    agencyName: opts.agencyName,
    agencyVoiceBrief: voice,
  })
  if (!result.ok) return result
  return { ok: true, data: ensureCampaignCaptionHashtags(result.data) }
}
