import "server-only"

import type { AiResult } from "@/lib/ai-result"
import { researchModel } from "@/lib/graphic-studio/constants"
import {
  type CaptionAdjustMode,
} from "@/lib/graphic-studio/caption-adjust"

export type { CaptionAdjustMode } from "@/lib/graphic-studio/caption-adjust"
export {
  CAPTION_ADJUST_MODES,
  CAPTION_ADJUST_LABELS,
  isCaptionAdjustMode,
} from "@/lib/graphic-studio/caption-adjust"

function adjustInstruction(mode: CaptionAdjustMode): string {
  switch (mode) {
    case "shorter":
      return "Make it noticeably shorter while keeping the key safety action, narrative beats, and closing hashtags. Aim for punchy short lines that still breathe."
    case "longer":
      return "Add one short useful beat of context or a clearer next step. Keep short paragraphs / line breaks. Do not ramble or add unverified claims."
    case "more_urgent":
      return "Increase urgency and clarity without fearmongering, clickbait, or exaggerated claims. A clear warning header is fine when it fits."
    case "calmer":
      return "Soften the tone — steady, reassuring, still clear about what residents should do. Keep the conversational agency voice."
    case "more_formal":
      return "Make the tone more formal and official for a government/public-safety account, while keeping short readable beats and a clear CTA."
    case "stronger_cta":
      return "Strengthen the call to action / closing beat so residents know exactly what to do next. Keep it to one clear CTA before the hashtags."
  }
}

async function completeCaption(
  system: string,
  user: string
): Promise<AiResult<string>> {
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) return { ok: false, reason: "missing_api_key" }

  try {
    const { default: OpenAI } = await import("openai")
    const openai = new OpenAI({ apiKey })
    const completion = await openai.chat.completions.create({
      model: researchModel(),
      temperature: 0.55,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    })
    const text = completion.choices?.[0]?.message?.content?.trim()
    if (!text) return { ok: false, reason: "empty_response" }
    return { ok: true, data: text.replace(/^["']|["']$/g, "").trim() }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    console.error("[graphic-studio/social-caption]", detail)
    return { ok: false, reason: "openai_error", detail }
  }
}

const CAPTION_SYSTEM = `You write the Facebook/Instagram caption that pairs with a public-safety graphic for a local agency PIO (police, fire, EMS, emergency management, or city/county government).

This is agency social voice for the community — not SaferU advertising, not a corporate PSA template, and not a press-release paste.

Voice and shape (match this style, do not copy sample posts verbatim):
- Conversational, punchy, with clear narrative beats
- Short paragraphs and short lines that breathe (line breaks welcome)
- Sometimes a quoted “inner dialogue” beat, or a clear warning header when the topic calls for it
- Clear CTA / closing beat that tells residents what to do
- End with relevant hashtags: always include #SaferNeighborhoodsTogether; include #SaferU when it fits the agency's usual tagging; add a few topic tags tied to this graphic (for example #9pmRoutine, #CrimePrevention, #ScamPrevention). Do not hashtag-stuff — usually 3–6 total.

Rules:
- Stay faithful to the graphic's approved headline and on-graphic message. Do not invent laws, stats, penalties, or new tips.
- If an agency name is provided, write in that agency's voice and name them naturally when it helps. If not, use a neutral local public-safety voice — never invent a department name.
- Prefer mobile-friendly short beats over one dense paragraph.
- Zero or one emoji max (a warning emoji on a scam/alert header is fine when it fits). No empty closers like "Stay safe!" or "Safety starts with you."
- Return ONLY the caption text — no quotes around the whole caption, no labels, no commentary.`

export async function generateSafetySocialCaption(opts: {
  topic: string
  headline: string
  message: string
  agencyName?: string
  agencyVoiceBrief?: string
}): Promise<AiResult<string>> {
  if (!opts.headline.trim() || !opts.message.trim()) {
    return { ok: false, reason: "empty_input" }
  }

  const agency = opts.agencyName?.trim() || "(agency name not provided — write in a natural local public-safety voice)"
  const voice = opts.agencyVoiceBrief?.trim()
  return completeCaption(
    CAPTION_SYSTEM,
    `Create a ready-to-post social media caption for this safety graphic.

Agency: ${agency}
${voice ? `\n${voice}\n` : ""}
Topic notes: ${opts.topic || "(none)"}
On-graphic headline: ${opts.headline}
On-graphic message: ${opts.message}

Write in PIO/agency social voice: conversational and punchy, short breathing lines, a clear action beat, and closing hashtags that include #SaferNeighborhoodsTogether plus topic tags. Not SaferU ads.${voice ? " Match the agency voice memory above so this PIO can use the caption with minimal edits." : ""}`
  )
}

export async function adjustSafetySocialCaption(opts: {
  caption: string
  mode: CaptionAdjustMode
  headline: string
  message: string
  agencyName?: string
  agencyVoiceBrief?: string
}): Promise<AiResult<string>> {
  if (!opts.caption.trim()) return { ok: false, reason: "empty_input" }

  const agency = opts.agencyName?.trim() || "(agency name not provided)"
  const voice = opts.agencyVoiceBrief?.trim()
  return completeCaption(
    CAPTION_SYSTEM,
    `Revise this social caption for the same safety graphic. Keep the PIO/agency social voice: conversational, punchy beats, clear CTA, and closing hashtags including #SaferNeighborhoodsTogether.

Adjust: ${adjustInstruction(opts.mode)}
${voice ? `\n${voice}\n` : ""}
Agency: ${agency}
On-graphic headline: ${opts.headline}
On-graphic message: ${opts.message}

Current caption:
${opts.caption}

Keep the same facts. Return ONLY the revised caption.`
  )
}
