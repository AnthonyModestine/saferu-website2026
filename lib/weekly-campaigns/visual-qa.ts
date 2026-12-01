import "server-only"

import { getSharp } from "@/lib/graphic-studio/sharp"
import {
  campaignChatParams,
  campaignVisionModels,
  isRetryableModelError,
} from "@/lib/weekly-campaigns/campaign-models"
import { isMisidentifiedExpectedLogo } from "@/lib/graphic-studio/qa-normalize"
import { assessCampaignLogoVisibility } from "@/lib/weekly-campaigns/logo-visibility"

export type CampaignVisualQa = {
  passed: boolean
  model: string
  issues: string[]
}

function extractJson(raw: string): { passed?: boolean; issues?: string[] } {
  const trimmed = raw.trim()
  const start = trimmed.indexOf("{")
  const end = trimmed.lastIndexOf("}")
  if (start < 0 || end <= start) return {}
  return JSON.parse(trimmed.slice(start, end + 1)) as { passed?: boolean; issues?: string[] }
}

async function previewJpeg(artwork: Buffer): Promise<string> {
  const sharp = await getSharp()
  const jpeg = await sharp(artwork)
    .resize({ width: 1024, withoutEnlargement: true })
    .jpeg({ quality: 70 })
    .toBuffer()
  return `data:image/jpeg;base64,${jpeg.toString("base64")}`
}

export async function inspectCampaignGraphic(opts: {
  artwork: Buffer
  headline: string
  message: string
  officialLogo: Buffer
  placement: "bottom-left" | "bottom-right"
}): Promise<CampaignVisualQa> {
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  const heuristic = await assessCampaignLogoVisibility({
    artwork: opts.artwork,
    officialLogo: opts.officialLogo,
    placement: opts.placement,
  })

  if (!apiKey) {
    return {
      passed: heuristic.visible,
      model: "logo-heuristic",
      issues: heuristic.visible ? [] : [heuristic.reason],
    }
  }

  const image = await previewJpeg(opts.artwork)
  const { default: OpenAI } = await import("openai")
  const openai = new OpenAI({ apiKey })
  const prompt = `Inspect this public-safety social graphic.
Headline that must be readable: ${opts.headline}
Educational message that must be readable: ${opts.message}
The only correct logo is the official SaferU logo. It must appear once in the ${opts.placement} corner, clearly visible at social-media size, with correct proportions, and without a colored square or plate behind it.
A visible SaferU wordmark is correct. Do not expect a police, fire, or city seal, and do not report SaferU as the wrong agency logo.
Fail the graphic if the SaferU logo is missing, duplicated, unreadable, or covered, or if the headline or message is cropped, badly misspelled, or too small to read comfortably on a phone.
Fail the graphic if the picture is only decorative and does not show the safety action in the headline and message.
Return JSON only: {"passed":true|false,"issues":["short reasons"]}`

  for (const model of campaignVisionModels()) {
    try {
      const completion = await openai.chat.completions.create({
        ...campaignChatParams(model),
        response_format: { type: "json_object" },
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              { type: "image_url", image_url: { url: image } },
            ],
          },
        ],
      })
      const raw = completion.choices[0]?.message?.content?.trim()
      if (!raw) continue
      const data = extractJson(raw)
      const reported = Array.isArray(data.issues) ? data.issues.map(String).filter(Boolean) : []
      const issues = reported.filter((issue) => !isMisidentifiedExpectedLogo(issue, "SaferU"))
      const logoComplaintWasOnlyIssue = reported.length > 0 && issues.length === 0
      const passed = heuristic.visible && issues.length === 0 && (data.passed === true || logoComplaintWasOnlyIssue)
      return {
        passed,
        model,
        issues: passed ? issues : issues.length ? issues : [heuristic.reason],
      }
    } catch (err) {
      if (!isRetryableModelError(err)) break
    }
  }

  return {
    passed: heuristic.visible,
    model: "logo-heuristic",
    issues: heuristic.visible ? [] : [heuristic.reason],
  }
}
