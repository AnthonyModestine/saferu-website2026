import "server-only"

import {
  campaignChatParams,
  campaignWriterModels,
  isRetryableModelError,
} from "@/lib/weekly-campaigns/campaign-models"
import {
  formatCurrentEventsBrief,
  nationalCurrentEventsPrompt,
  parseCurrentEvents,
} from "@/lib/weekly-campaigns/current-events"

function extractJson(raw: string): unknown {
  const trimmed = raw.trim().replace(/^```json\s*/i, "").replace(/```$/, "")
  const start = trimmed.indexOf("{")
  const end = trimmed.lastIndexOf("}")
  if (start < 0 || end <= start) throw new Error("Current events did not return JSON")
  return JSON.parse(trimmed.slice(start, end + 1))
}

function responseText(response: {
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

async function searchCurrentEvents(prompt: string): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set")
  const { default: OpenAI } = await import("openai")
  const openai = new OpenAI({ apiKey })
  let lastError = "Current events search failed"
  for (const model of campaignWriterModels()) {
    try {
      const response = await openai.responses.create({
        ...campaignChatParams(model),
        tools: [{ type: "web_search" }],
        input: prompt,
      })
      const text = responseText(response as never)
      if (text) return text
      lastError = "Empty current events response"
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err)
      if (!isRetryableModelError(err)) break
    }
  }
  throw new Error(lastError)
}

/** Verified national conditions for this week. An empty search does not invent an event. */
export async function gatherNationalCurrentEvents(dateContext: string): Promise<string> {
  try {
    const raw = await searchCurrentEvents(nationalCurrentEventsPrompt(dateContext))
    return formatCurrentEventsBrief(parseCurrentEvents(extractJson(raw)))
  } catch (err) {
    console.error("[weekly-campaigns] current events", err)
    return formatCurrentEventsBrief([])
  }
}
