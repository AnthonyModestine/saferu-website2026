import "server-only"

import { toFile } from "openai"
import type { AiResult } from "@/lib/ai-result"
import { resolveImageModelAndQuality } from "@/lib/ai-config/phase2"
import { GRAPHIC_SIZE } from "@/lib/graphic-studio/constants"
import type { CreativeStrategy } from "@/lib/ai-intelligence/creative-strategy"
import { buildImagePrompt } from "@/lib/graphic-studio/prompts"
import { compositeAgencyLogo } from "@/lib/graphic-studio/logo-composite"
import { createBlankCanvasBuffer, type LogoAsset } from "@/lib/graphic-studio/logo-assets"

/** gpt-image-2.5-sunburst supports 2048x1152; OpenAI SDK types may lag behind. */
const IMAGE_SIZE = GRAPHIC_SIZE as "1536x1024"

type ImageUsage = {
  input_tokens?: number
  output_tokens?: number
  input_tokens_details?: { image_tokens?: number; text_tokens?: number }
}

type GeneratedArtwork = {
  buffer: Buffer
  model: string
  usage?: ImageUsage
  /** True only when the exact agency logo file was pasted onto the artwork. */
  logoApplied?: boolean
}

async function generateArtworkTextOnly(
  prompt: string,
  openai: InstanceType<(typeof import("openai"))["default"]>,
  model: string,
  quality: string
): Promise<GeneratedArtwork | null> {
  try {
    const response = await openai.images.generate({
      model,
      prompt,
      n: 1,
      size: IMAGE_SIZE,
      quality: quality as "high",
    })
    const b64 = response.data?.[0]?.b64_json
    if (!b64) return null
    const usage = (response as { usage?: ImageUsage }).usage
    return { buffer: Buffer.from(b64, "base64"), model: `${model}+generate`, usage }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    console.warn("[graphic-studio/generate-image] images.generate failed:", detail)
    return null
  }
}

async function generateArtworkWithLogo(
  prompt: string,
  logo: LogoAsset,
  openai: InstanceType<(typeof import("openai"))["default"]>,
  model: string,
  quality: string
): Promise<GeneratedArtwork | null> {
  try {
    // Blank 16:9 canvas + logo reference for adaptLogoColor / model-placed paths only.
    // Customer Graphic Studio pastes the exact Agency Settings file after generation.
    const canvas = await createBlankCanvasBuffer()
    const canvasFile = await toFile(canvas, "canvas.png", { type: "image/png" })
    const ext = logo.mimeType.includes("jpeg") || logo.mimeType.includes("jpg") ? "jpg" : "png"
    const logoFile = await toFile(logo.buffer, `agency-logo.${ext}`, { type: logo.mimeType })

    const response = await openai.images.edit({
      model,
      image: [canvasFile, logoFile],
      prompt,
      n: 1,
      size: IMAGE_SIZE,
      quality: quality as "high",
    })
    const b64 = response.data?.[0]?.b64_json
    if (!b64) return null
    const usage = (response as { usage?: ImageUsage }).usage
    return { buffer: Buffer.from(b64, "base64"), model: `${model}+edit+logo`, usage }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    console.warn("[graphic-studio/generate-image] images.edit with logo failed:", detail)
    return null
  }
}

export async function generateSafetyArtwork(opts: {
  approvedHeadline: string
  approvedMessage: string
  messageFormat?: string
  visualConcept: string
  importantVisualDetails: string[]
  visualNotes?: string
  style: string
  logo?: LogoAsset | null
  topic?: string
  audience?: string
  creativeStrategy?: CreativeStrategy | null
  /** Campaign-only: reserve corner when logo is null for post-composite branding. */
  reserveBrandCorner?: "bottom-left" | "bottom-right" | null
  /**
   * Preferred corner when logo is attached.
   * Customer Graphic Studio leaves unset → bottom-right default in prompts.
   */
  logoCorner?: "bottom-left" | "bottom-right" | null
  /**
   * Weekly Campaigns only. Customer Graphic Studio leaves this unset and keeps
   * the shared image model and quality.
   */
  imageModel?: string | null
  /**
   * Weekly Campaigns only. Lets the logo change color so it stays visible,
   * without a white plate behind it. Customer Graphic Studio leaves this unset.
   */
  adaptLogoColor?: boolean
  /** Weekly Campaigns only. Customer Graphic Studio leaves this unset. */
  glanceableCopy?: boolean
}): Promise<AiResult<GeneratedArtwork & { promptUsed: string }>> {
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) return { ok: false, reason: "missing_api_key" }

  const resolved = resolveImageModelAndQuality()
  const model = opts.imageModel?.trim() || resolved.model
  const quality = opts.imageModel?.trim() ? "high" : resolved.quality

  // Customer Graphic Studio: never let the image model paint the agency logo.
  // Generate artwork with a reserved corner, then paste the exact Agency Settings file.
  // Weekly Campaigns may still attach a logo when they opt into recolor (adaptLogoColor).
  const lockExactLogo = Boolean(opts.logo) && !opts.adaptLogoColor
  const exactCorner = opts.logoCorner === "bottom-left" ? "bottom-left" : "bottom-right"

  const prompt = buildImagePrompt({
    approvedHeadline: opts.approvedHeadline,
    approvedMessage: opts.approvedMessage,
    messageFormat: opts.messageFormat,
    visualConcept: opts.visualConcept,
    importantVisualDetails: opts.importantVisualDetails,
    visualNotes: opts.visualNotes || "",
    style: opts.style,
    hasLogoReference: lockExactLogo ? false : Boolean(opts.logo),
    logoWidth: lockExactLogo ? undefined : opts.logo?.width,
    logoHeight: lockExactLogo ? undefined : opts.logo?.height,
    topic: opts.topic,
    audience: opts.audience,
    creativeStrategy: opts.creativeStrategy,
    reserveBrandCorner: lockExactLogo
      ? exactCorner
      : opts.logo
        ? null
        : opts.reserveBrandCorner ?? null,
    logoCorner: lockExactLogo ? null : opts.logo ? opts.logoCorner ?? null : null,
    adaptLogoColor: opts.adaptLogoColor,
    glanceableCopy: opts.glanceableCopy,
  })

  try {
    const { default: OpenAI } = await import("openai")
    const openai = new OpenAI({ apiKey })

    // Recolor / model-placed path only (campaigns). Customer path uses paste-after below.
    if (opts.logo && !lockExactLogo) {
      const withLogo = await generateArtworkWithLogo(prompt, opts.logo, openai, model, quality)
      if (withLogo) {
        return {
          ok: true,
          data: { ...withLogo, logoApplied: true, promptUsed: prompt },
        }
      }
      return {
        ok: false,
        reason: "openai_error",
        detail: "OpenAI could not generate the graphic with your agency logo.",
      }
    }

    let artwork = await generateArtworkTextOnly(prompt, openai, model, quality)
    if (!artwork) {
      // One retry for transient provider failures (common on images.generate).
      artwork = await generateArtworkTextOnly(prompt, openai, model, quality)
    }
    if (!artwork) {
      return { ok: false, reason: "openai_error", detail: "Image generation failed." }
    }

    if (lockExactLogo && opts.logo) {
      try {
        artwork.buffer = await compositeAgencyLogo(artwork.buffer, opts.logo.buffer, {
          placement: exactCorner,
          size: "medium",
          scrubUnderlay: true,
        })
        artwork.model = `${artwork.model}+exact-logo`
        artwork.logoApplied = true
      } catch (compositeErr) {
        // Scrub can fail on odd corner samples — paste without scrub rather than blanking.
        console.warn(
          "[graphic-studio/generate-image] logo composite with scrub failed; retrying without scrub:",
          compositeErr instanceof Error ? compositeErr.message : compositeErr
        )
        try {
          artwork.buffer = await compositeAgencyLogo(artwork.buffer, opts.logo.buffer, {
            placement: exactCorner,
            size: "medium",
            scrubUnderlay: false,
          })
          artwork.model = `${artwork.model}+exact-logo`
          artwork.logoApplied = true
        } catch (retryErr) {
          // Keep the model graphic — customer still gets artwork; route warns about logo.
          const detail = retryErr instanceof Error ? retryErr.message : String(retryErr)
          console.error(
            "[graphic-studio/generate-image] logo composite failed; delivering unbranded artwork:",
            detail
          )
          artwork.logoApplied = false
        }
      }
    }

    return { ok: true, data: { ...artwork, promptUsed: prompt } }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    console.error("[graphic-studio/generate-image] error:", detail)
    return { ok: false, reason: "openai_error", detail }
  }
}
