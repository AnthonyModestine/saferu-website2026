import { z } from "zod"
import { agencyCopyRules, articleGoalLines } from "@/lib/weekly-campaigns/agency-voice"
import {
  campaignChatParams,
  campaignWriterModels,
  isRetryableModelError,
} from "@/lib/weekly-campaigns/campaign-models"
import { normalizeMessageFormat } from "@/lib/weekly-campaigns/draft-normalize"
import { ensureCampaignCaptionHashtags } from "@/lib/weekly-campaigns/social-hashtags"
import type { WeeklyCampaign, WeeklyCampaignPost } from "@/lib/weekly-campaigns/types"

const focusedCopySchema = z.object({
  headline: z.string().trim().min(2).max(140),
  message: z.string().trim().min(2).max(500),
  caption: z.string().trim().min(2).max(1800),
  messageFormat: z.string().optional(),
})

/** What the writer sees before it writes the words on one graphic. */
export function focusPostPrompt(campaign: WeeklyCampaign, post: WeeklyCampaignPost): string {
  return `Write the words for one public-safety graphic and the social message that goes with it.

${articleGoalLines(campaign)}

This post's lesson: ${post.topic || post.headline}
Current headline: ${post.headline}
Current words on the graphic: ${post.message}
Current social message: ${post.caption || "(none)"}

The headline and the words on the graphic must be about this article.
If the article is "Holiday Cooking Fire Safety", the graphic needs a holiday cooking message. "Stay in the kitchen" with no holiday is the wrong message.
You choose the wording and how the words are arranged. One clear action is enough. A couple of tips is fine, such as lock your doors, turn your lights on, and bring packages in. Sometimes add why the action matters, such as keeping the tree three feet from the fireplace so a spark does not start a fire. The words can be a bit more educational than a slogan, but do not pile on extra tips. Sometimes, not always, leave the literal placeholder [agency name] so the department can type its own name. Do not invent a city or department name. A resident only has a couple of seconds, so do not overload the graphic.
The social message is what the department posts under the picture. It can say a little more, and it stays on this article.
${agencyCopyRules(campaign.agencyAudience)}
Do not invent statistics, laws, phone numbers, or local incidents.

Return JSON only: {"headline":"","message":"","messageFormat":"paragraph","caption":""}`
}

function extractJson(raw: string): unknown {
  const start = raw.indexOf("{")
  const end = raw.lastIndexOf("}")
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(raw.slice(start, end + 1))
  } catch {
    return null
  }
}

/**
 * Rewrite one post so the graphic and its social message belong to the article.
 * Keeps the current words if the writer is unavailable.
 */
export async function focusCampaignPostOnArticle(
  campaign: WeeklyCampaign,
  post: WeeklyCampaignPost
): Promise<boolean> {
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) return false
  const { default: OpenAI } = await import("openai")
  const openai = new OpenAI({ apiKey })
  const prompt = focusPostPrompt(campaign, post)

  for (const model of campaignWriterModels()) {
    try {
      const completion = await openai.chat.completions.create({
        ...campaignChatParams(model),
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "You write short public-safety graphics for a local department. Return JSON only. Do not invent facts.",
          },
          { role: "user", content: prompt },
        ],
      })
      const raw = completion.choices[0]?.message?.content?.trim()
      if (!raw) continue
      const parsed = focusedCopySchema.safeParse(extractJson(raw))
      if (!parsed.success) continue
      post.headline = parsed.data.headline
      post.message = parsed.data.message
      post.caption = ensureCampaignCaptionHashtags(parsed.data.caption)
      post.messageFormat = normalizeMessageFormat(parsed.data.messageFormat)
      return true
    } catch (err) {
      if (!isRetryableModelError(err)) break
    }
  }
  return false
}
