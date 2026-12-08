export const GRAPHIC_WIDTH = 2048
export const GRAPHIC_HEIGHT = 1152
export const GRAPHIC_SIZE = `${GRAPHIC_WIDTH}x${GRAPHIC_HEIGHT}` as const

export const LOGO_MAX_WIDTH = 260
export const LOGO_MAX_HEIGHT = 130
export const LOGO_MARGIN_RIGHT = 62
export const LOGO_MARGIN_BOTTOM = 48

export const MAX_GENERATION_ATTEMPTS = 3
/** Bounded targeted image corrections after a failed inspection (internal; no extra customer credit). */
export const MAX_CORRECTION_ATTEMPTS = 2
/**
 * Messaging / text-fidelity defects get the full correction budget before logo paste
 * and before any soft "deliver with warning" outcome.
 */
export const TEXT_FIDELITY_MAX_AUTO_REVISIONS = MAX_CORRECTION_ATTEMPTS

export function researchModel(): string {
  return process.env.OPENAI_GRAPHIC_RESEARCH_MODEL?.trim() || "gpt-4.1"
}

export function imageModel(): string {
  // Sunburst: best quality + precise edits for polished public-safety graphics.
  // Experimental variants: resolveImageModelAndQuality() in lib/ai-config/phase2.ts
  return process.env.OPENAI_GRAPHIC_IMAGE_MODEL?.trim() || "gpt-image-2.5-sunburst"
}

export function qaModel(): string {
  return process.env.OPENAI_GRAPHIC_QA_MODEL?.trim() || "gpt-4o-mini"
}
