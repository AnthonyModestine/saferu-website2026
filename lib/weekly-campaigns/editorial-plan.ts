import "server-only"

import { SHARED_GRAPHIC_PLACE_RULE } from "@/lib/weekly-campaigns/agency-voice"
import { CONCISE_MESSAGING_TARGETS } from "@/lib/weekly-campaigns/creative-brief"
import {
  campaignChatParams,
  campaignVisionModels,
  campaignWriterModels,
  isRetryableModelError,
} from "@/lib/weekly-campaigns/campaign-models"
import {
  campaignDraftSchema,
  normalizeCampaignDraft,
  type WeeklyCampaignDraft,
} from "@/lib/weekly-campaigns/draft-normalize"
import type { CampaignAgencyAudience, CampaignSource } from "@/lib/weekly-campaigns/types"

export type { WeeklyCampaignDraft }

function extractJson(raw: string): unknown {
  const trimmed = raw.trim().replace(/^```json\s*/i, "").replace(/```$/, "")
  const start = trimmed.indexOf("{")
  const end = trimmed.lastIndexOf("}")
  if (start < 0 || end <= start) throw new Error("Campaign planner did not return JSON")
  return JSON.parse(trimmed.slice(start, end + 1))
}

function extractResponsesText(response: {
  output_text?: string
  output?: ReadonlyArray<{
    type?: string
    content?: ReadonlyArray<{ type?: string; text?: string }>
  }>
}): string | null {
  if (response.output_text?.trim()) return response.output_text.trim()
  for (const item of response.output || []) {
    if (item.type !== "message") continue
    for (const part of item.content || []) {
      if (part.type === "output_text" && part.text) return part.text
    }
  }
  return null
}

function plannerPrompt(dateContext: string, inventory: string, currentEvents: string): string {
  return `You are SaferU's internal public information officer and creative director.
You plan educational social campaigns that real police departments, fire departments, and emergency management agencies can publish in their own voice.

TODAY AND PUBLICATION WINDOW
${dateContext}

${currentEvents}

EXISTING SAFERU INVENTORY
${inventory || "(none)"}

EDITORIAL JUDGMENT
Plan what agencies should realistically start sharing during the coming publication week.
Do not build a holiday campaign only because the holiday falls in the same month.
Choose the public-education window. Examples of judgment, not a fixed calendar:
- Late November and early December: shopping safety, package theft, online scams, vehicle break-ins, decorating safety, holiday home security.
- Early to mid-December: Christmas tree fires, holiday electrical and heating safety, winter weather, package theft.
- Mid to late December: holiday travel, cooking safety, home security while away, winter driving.
- About 7–14 days before New Year's Eve: impaired driving, sober rides, fireworks, celebrations, pedestrian safety.
Do not lead with New Year's content in the first week of December.
Adapt this judgment to the actual date. Do not copy these examples as the campaigns.
whyThisWeek must explain the week in the date above. Never say a different month is a good time.
A summer cookout, grill season, or "June" article is wrong when the date is December. Holiday cooking in December means holiday meals at home, not a cookout.
Do not copy the season from a search result or an older article.

Before choosing topics, weigh current relevance, publication timing, urgency, educational value, nationwide usefulness, seasonal fit, public-safety impact, and whether SaferU already covered the topic.
Skip topics that are premature, outdated, repetitive, or not useful this week.
Recommend saved campaigns from the inventory when they already fit. Do not ask for near-duplicate new campaigns.

RESEARCH
The current-events list above was already looked up. Use it. When it names a real condition, warning, or observance, at least one article teaches that and cites its source. The other articles can be seasonal education that fits this week.
Do not invent a hurricane, a cold snap, an FBI warning, a drug take-back day, or an awareness week that is not on that list.
Do not invent statistics, crime trends, local incidents, laws, agency statements, or emergency conditions.
Do not imply a national issue is happening in one town unless a source says so.
Save source name and URL. Content must stay usable by agencies across the United States.
Do not invent agency names, phone numbers, or addresses.

ARTICLE GOAL
Each campaign has one goal, stated in its title, summary, and whyThisWeek.
Every headline and on-graphic message must be recognizable as that article. A holiday cooking article needs a holiday cooking message. Do not write a generic tip that could run any week and leave the article's situation out.
Do not add a side lesson the article is not about.
${SHARED_GRAPHIC_PLACE_RULE}

VOICE
Write so the agency who posts it feels like they wrote it.
Match agencyAudience: police sounds like a local officer, fire like a fire educator, emergency management like the office that handles storms, general like a community safety office.
Not a marketing agency, influencer, chatbot, or SaferU advertisement.
Captions are OpenAI-written for the department to paste as their own — not SaferU marketing copy.

ON-GRAPHIC EDUCATION
${CONCISE_MESSAGING_TARGETS.guidance}
Headline: ${CONCISE_MESSAGING_TARGETS.headlineWords}.
Words on the graphic: ${CONCISE_MESSAGING_TARGETS.supportingWords}.
Together: ${CONCISE_MESSAGING_TARGETS.totalWords}.
A resident only has a couple of seconds. The words can teach a little more than a slogan when a short reason helps. Teach one action, or a couple of tips when that is clearer. Do not overload the graphic.
Each post teaches a different action that still belongs to this article.
messageFormat may be "paragraph", "callout", or "bullets". Use whichever fits. Do not treat that field as a layout order.
visualConcept is a picture suggestion. Vary it across the posts: a real scene, an illustration, and at least one cartoon with a light joke that still teaches the article, such as an elf getting pulled over for drinking and driving. Do not make every post a cartoon or a joke. The image model chooses the final design.

PAIRED SOCIAL MESSAGE
${CONCISE_MESSAGING_TARGETS.captionWords}.
This is what the department posts with the picture. It can add a little context. It must stay on this article.
Write every caption with OpenAI in agency voice — not SaferU advertising. End every caption with exactly #SaferU and #SaferNeighborhoodsTogether. No other hashtags. No invented facts.
Do not open every caption the same way.

EACH CAMPAIGN
Exactly 3 campaigns, each with 4 to 6 posts. The editor always chooses among three articles.
summary is required. It is one short sentence a member can read on the What's New card, and every post message serves it. Do not add a second sentence.
theme is exactly one of seasonal, weather, crime_trend, holiday, community_safety.
whyThisWeek is required.
Every post needs its own topic. Do not leave topic blank.
creativeBrief.motifs, creativeBrief.include, and creativeBrief.avoid are arrays of short strings, not one paragraph.
Include agencyAudience (police | fire | emergency_management | general), publicationStart and publicationEnd as YYYY-MM-DD, relevantEvent, timingReason, evergreen, and sources.
Also include outreachSubject and outreachMessage. This is the email SaferU sends to an agency, not the words on the graphic. Write two or three sentences with substance: what is happening this week, why residents are at risk, and what the article helps them do. Use the holiday or real event when there is one. Then tell them to remind their residents how to avoid becoming a victim, with two or three actions from the posts. Example shape, not words to copy: "With the holidays around the corner, packages are landing on millions of doorsteps, which means too many opportunities for package theft. Remind your residents how to avoid becoming a victim: bring packages inside, ask a neighbor to watch the door, and do not leave a box out overnight." End with a blank line, then "Find {title} here:" and the literal placeholder {{articleUrl}} on its own line. Start with Hi {{name}}. Do not add a signature.
Do not prescribe a layout sequence. The image model decides each graphic.
SaferU's real logo is attached later at the bottom-left or bottom-right. Do not invent badges.

Return JSON only in this shape:
{"weekLabel":"","savedRecommendations":[{"campaignId":"","reason":""}],"campaigns":[{"title":"","summary":"the goal of this article","theme":"community_safety","whyThisWeek":"","agencyAudience":"police","publicationStart":"YYYY-MM-DD","publicationEnd":"YYYY-MM-DD","relevantEvent":"","timingReason":"","evergreen":false,"sources":[{"name":"","url":""}],"outreachSubject":"","outreachMessage":"Hi {{name}},\\n\\n{{articleUrl}}","creativeBrief":{"holidaySeasonalContext":"","visualIdentity":"","palette":"","setting":"","motifs":[""],"photoIllustrationDirection":"","typography":"","tone":"","include":[""],"avoid":[""],"brandingRequirements":"","layoutVarietyNotes":""},"posts":[{"topic":"","headline":"","message":"words on the graphic that serve the article goal","messageFormat":"paragraph","visualConcept":"","importantVisualDetails":[""],"caption":"what the department posts under the graphic"}]}]}`
}

async function completeDraft(prompt: string): Promise<{ raw: string; model: string }> {
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set")
  const { default: OpenAI } = await import("openai")
  const openai = new OpenAI({ apiKey })
  let lastError = "Campaign planner failed"

  for (const model of campaignWriterModels()) {
    try {
      const response = await openai.responses.create({
        ...campaignChatParams(model),
        tools: [{ type: "web_search" }],
        input: prompt,
      })
      const text = extractResponsesText(response as never)
      if (text) return { raw: text, model: `${model}+web_search` }
      lastError = "Empty planner response"
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err)
      if (!isRetryableModelError(err) && !/web_search|tool/i.test(lastError)) {
        try {
          const response = await openai.responses.create({
            ...campaignChatParams(model),
            tools: [{ type: "web_search_preview" as never }],
            input: prompt,
          })
          const text = extractResponsesText(response as never)
          if (text) return { raw: text, model: `${model}+web_search_preview` }
        } catch (inner) {
          lastError = inner instanceof Error ? inner.message : String(inner)
        }
      }
    }

    try {
      const completion = await openai.chat.completions.create({
        ...campaignChatParams(model),
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "You are SaferU's public information officer. Return only JSON. Do not invent facts, statistics, or local incidents.",
          },
          { role: "user", content: prompt },
        ],
      })
      const text = completion.choices[0]?.message?.content?.trim()
      if (text) return { raw: text, model }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err)
      if (!isRetryableModelError(err)) break
    }
  }

  throw new Error(lastError)
}

export async function createWeeklyCampaignDraft(opts: {
  dateContext: string
  inventory: string
  currentEvents: string
}): Promise<{ draft: WeeklyCampaignDraft; model: string }> {
  const { raw, model } = await completeDraft(
    plannerPrompt(opts.dateContext, opts.inventory, opts.currentEvents)
  )
  const parsed = campaignDraftSchema.safeParse(normalizeCampaignDraft(extractJson(raw)))
  if (!parsed.success) {
    throw new Error(`Campaign planner invalid JSON: ${parsed.error.message}`)
  }
  return { draft: parsed.data, model }
}

export async function reviewCampaignEditorially(summary: string): Promise<{
  summary: string
  model: string
}> {
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) return { summary: "Editorial review skipped: no API key.", model: "none" }
  const { default: OpenAI } = await import("openai")
  const openai = new OpenAI({ apiKey })
  const prompt = `Review this SaferU weekly campaign pack for an internal editor. Do not rewrite the posts.
Check agency voice, actionable education, duplicate tips, publication timing, and whether each caption matches its graphic topic.
Flag only real problems. Return JSON: {"summary":"...","flags":["..."]}.

${summary}`
  for (const model of campaignWriterModels()) {
    try {
      const completion = await openai.chat.completions.create({
        ...campaignChatParams(model),
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: "You are SaferU's editorial reviewer. Return JSON only." },
          { role: "user", content: prompt },
        ],
      })
      const raw = completion.choices[0]?.message?.content?.trim()
      if (!raw) continue
      const data = extractJson(raw) as { summary?: string; flags?: string[] }
      const flags = Array.isArray(data.flags) ? data.flags.map(String).filter(Boolean) : []
      const text = [data.summary || "Editorial review complete.", ...flags.map((flag) => `- ${flag}`)].join(
        "\n"
      )
      return { summary: text, model }
    } catch (err) {
      if (!isRetryableModelError(err)) break
    }
  }
  return { summary: "Editorial review could not be completed. Campaigns are still ready for manual review.", model: "unavailable" }
}

export function visionModelOrder(): string[] {
  return campaignVisionModels()
}

export function asAudience(value: string): CampaignAgencyAudience {
  if (
    value === "police" ||
    value === "fire" ||
    value === "emergency_management" ||
    value === "general"
  ) {
    return value
  }
  return "general"
}

export function cleanSources(sources: { name: string; url: string }[]): CampaignSource[] {
  return sources
    .map((source) => ({ name: source.name.trim(), url: source.url.trim() }))
    .filter((source) => /^https?:\/\//i.test(source.url))
    .slice(0, 8)
}
