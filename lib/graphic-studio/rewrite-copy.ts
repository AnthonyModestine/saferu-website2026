import "server-only"

import type { AiResult } from "@/lib/ai-result"
import { researchModel } from "@/lib/graphic-studio/constants"
import { CUSTOMER_WORDING_RULE } from "@/lib/graphic-studio/customer-wording"

export async function rewriteGraphicCopyForEdit(opts: {
  headline: string
  message: string
  editRequest: string
}): Promise<AiResult<{ headline: string; message: string }>> {
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) return { ok: false, reason: "missing_api_key" }

  const headline = opts.headline.trim()
  const message = opts.message.trim()
  const editRequest = opts.editRequest.trim()
  if (!headline || !message || editRequest.length < 4) {
    return { ok: false, reason: "empty_input" }
  }

  try {
    const { default: OpenAI } = await import("openai")
    const openai = new OpenAI({ apiKey })
    const completion = await openai.chat.completions.create({
      model: researchModel(),
      temperature: 0.4,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `You revise the words already approved for a public-safety graphic.
${CUSTOMER_WORDING_RULE}
Keep the same safety fact and the action residents should take. Do not add new tips, statistics, or agency names.
If they describe a mood, such as jolly, festive, or educational, change the headline and message to match and keep the safety fact.
If they only ask about layout or the picture, return the current headline and message unchanged.
Headline: under 80 characters. Message: under 420 characters.
Return JSON only: {"headline":"...","message":"..."}`,
        },
        {
          role: "user",
          content: `Current headline: ${headline}
Current message: ${message}
Change requested: ${editRequest}`,
        },
      ],
    })
    const raw = completion.choices?.[0]?.message?.content?.trim()
    if (!raw) return { ok: false, reason: "empty_response" }
    const parsed = JSON.parse(raw) as { headline?: unknown; message?: unknown }
    const nextHeadline = String(parsed.headline || "").trim().slice(0, 80)
    const nextMessage = String(parsed.message || "").trim().slice(0, 420)
    if (!nextHeadline || !nextMessage) return { ok: false, reason: "invalid_json" }
    return { ok: true, data: { headline: nextHeadline, message: nextMessage } }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    console.error("[graphic-studio/rewrite-copy]", detail)
    return { ok: false, reason: "openai_error", detail }
  }
}
