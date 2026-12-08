/**
 * Lean image prompt — modeled on Phase 4 / final-benchmark winning briefs.
 * Production candidate via SAFERU_AI_PRODUCTION_IMAGE_LEAN=1 or SAFERU_AI_PROMPT_MODE=lean.
 */

import type { CreativeStrategy } from "@/lib/ai-intelligence/creative-strategy"
import { validateCreativeStrategyForImage } from "@/lib/ai-intelligence/creative-strategy-guard"
import {
  filterEssentialSafetyConstraints,
  scrubVisualIdeaForApprovedCopy,
} from "@/lib/graphic-studio/essential-safety-constraints"
import { productionLeanImageEnabled } from "@/lib/ai-config/production"

export const LEAN_IMAGE_PROMPT_VERSION = "lean-image-v2"

export type LeanImagePromptInput = {
  approvedHeadline: string
  approvedMessage: string
  style?: string
  visualNotes?: string
  /** Straightforward visual idea (Variant A). */
  visualIdea?: string
  /** Shared across Variant A and B for fair comparison. */
  communicationObjective?: string
  /** When present and valid, replaces visualIdea (Variant B). */
  creativeStrategy?: CreativeStrategy | null
  hasLogoReference: boolean
  canvasLabel?: string
  /** Raw research details — filtered to essential safety only. */
  importantVisualDetails?: string[]
  /** Pre-filtered constraints (used as-is when provided). */
  essentialSafetyConstraints?: string[]
  /** Reserve corner(s) for programmatic logo when no logo is attached. */
  reserveBrandCorner?: "bottom-left" | "bottom-right" | "either-bottom" | null
  /**
   * Preferred corner when a logo reference is attached.
   * Customer Graphic Studio leaves this unset → bottom-right default.
   */
  logoCorner?: "bottom-left" | "bottom-right" | null
  /** Weekly Campaigns only. Customer prompts leave this unset. */
  adaptLogoColor?: boolean
}

function logoRequirement(
  hasLogo: boolean,
  reserveBrandCorner?: "bottom-left" | "bottom-right" | "either-bottom" | null,
  logoCorner?: "bottom-left" | "bottom-right" | null,
  adaptLogoColor?: boolean
): string {
  if (hasLogo) {
    if (adaptLogoColor) {
      const corner = logoCorner === "bottom-left" ? "bottom-left" : "bottom-right"
      return `Place the supplied official agency logo once in the ${corner} corner (~14–18% width). Recolor it — white, black, or another fitting color — when that makes it easier to see. Do not put a white box, colored square, plate, or backdrop behind it. Preserve proportions (scale only). Do not invent, stretch, or duplicate logos.`
    }
    return `Place the supplied official logo file on the graphic, in the bottom-right, the bottom-left, or another open spot where it stays readable. The logo is untouchable. Scale only so it fits. That is the only change allowed. Do not edit, distort, redraw, recolor, stretch, skew, rotate, trace, crop, warp, or invent a different badge. Do not change its colors, letters, shapes, spacing, or proportions. No box or plate behind it. Do not cover it with text. The request never applies to the logo.`
  }
  if (reserveBrandCorner === "either-bottom") {
    return `Keep BOTH bottom corners clear of headline text, message text, faces, and important subjects (~18% width each). Put copy higher so a logo can sit cleanly in either bottom corner. Do NOT draw any logo, badge, seal, wordmark, or placeholder. The official logo is pasted afterward into the clearer bottom corner, unchanged.`
  }
  if (reserveBrandCorner === "bottom-left" || reserveBrandCorner === "bottom-right") {
    const corner =
      reserveBrandCorner === "bottom-left" ? "bottom-left" : "bottom-right"
    return `Leave the ${corner} corner clear of text and important subjects. Do NOT draw any logo, badge, seal, wordmark, or placeholder. The official logo file is pasted on afterward, unchanged. Do not paint, trace, recolor, or approximate it.`
  }
  return "Do not invent a fake department badge, seal, or logo. Do not add commercial brand logos or fabricated agency branding."
}

/**
 * Build a short assignment-style prompt. Omit empty optional sections.
 * Variant A vs B should differ only in VISUAL DIRECTION.
 */
export function compileLeanImagePrompt(input: LeanImagePromptInput): string {
  const validated = input.creativeStrategy
    ? validateCreativeStrategyForImage(input.creativeStrategy, {
        approvedHeadline: input.approvedHeadline,
        approvedMessage: input.approvedMessage,
      })
    : { ok: false as const, reason: "none" }

  const rawVisualDirection = validated.ok
    ? validated.visualDirection
    : (input.visualIdea || "").trim()
  const visualDirection = scrubVisualIdeaForApprovedCopy(rawVisualDirection, {
    approvedHeadline: input.approvedHeadline,
    approvedMessage: input.approvedMessage,
  })

  const objective = (input.communicationObjective || "").trim()
  const style = (input.style || "").trim()
  const canvas = input.canvasLabel || "2048×1152 (16:9) finished social graphic"

  const extras =
    input.essentialSafetyConstraints && input.essentialSafetyConstraints.length > 0
      ? input.essentialSafetyConstraints.filter(Boolean)
      : filterEssentialSafetyConstraints(input.importantVisualDetails, {
          customerVisualNotes: input.visualNotes,
          max: 3,
        })

  const lines: string[] = [
    "Create an exceptional professional public safety graphic suitable for publication by an official public safety agency.",
    "",
  ]

  if (objective) {
    lines.push("COMMUNICATION OBJECTIVE:", objective, "")
  }

  lines.push(
    "HEADLINE — EXACT TEXT:",
    input.approvedHeadline,
    "",
    "MESSAGE — EXACT TEXT:",
    input.approvedMessage,
    ""
  )

  if (visualDirection) {
    lines.push("VISUAL DIRECTION:", visualDirection, "")
  }

  if (style) {
    lines.push("STYLE:", style, "")
  }

  lines.push("REQUIREMENTS:")
  lines.push(
    "- Make the message immediately understandable and readable on mobile devices."
  )
  lines.push("- Preserve the exact approved wording.")
  lines.push(
    "- If that wording is festive, seasonal, or warmer, print it that way. Do not replace it with plainer official language."
  )
  lines.push("- Ensure safety practices and visual representations are accurate.")
  lines.push(
    "- Do not introduce unsupported information or unapproved text (including speech bubbles, phone-screen messages, slogans, URLs, or hashtags)."
  )
  lines.push(
    `- ${logoRequirement(input.hasLogoReference, input.reserveBrandCorner, input.logoCorner, input.adaptLogoColor)}`
  )
  for (const c of extras) {
    lines.push(`- ${c}`)
  }
  lines.push("")
  lines.push("OUTPUT:", canvas)
  lines.push("")
  lines.push(
    "Exercise professional artistic judgment to create a distinctive, cohesive and visually compelling design."
  )

  return lines.join("\n")
}

/** Lean image path — prompt mode lean or production-candidate flag (research stays separately gated). */
export function leanImagePromptEnabled(): boolean {
  return productionLeanImageEnabled()
}

/** Variant A = autonomy (no strategist concept). Variant B = attach validated strategy concept. */
export function imageExecutionVariant(): "autonomy" | "creative_direction" {
  const v = process.env.SAFERU_AI_IMAGE_VARIANT?.trim().toLowerCase()
  if (v === "creative_direction" || v === "b") return "creative_direction"
  return "autonomy"
}

/** Shared communication objective for fair A/B comparison. */
export function sharedCommunicationObjective(opts: {
  strategyObjective?: string
  headline: string
  message: string
}): string {
  const fromStrategy = (opts.strategyObjective || "").trim()
  if (fromStrategy) return fromStrategy
  const first = opts.message.trim().split(/(?<=[.!?])\s+/)[0] || opts.headline
  return first.slice(0, 220)
}
