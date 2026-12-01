import "server-only"

import { readFile } from "fs/promises"
import path from "path"
import { generateSafetyGraphic } from "@/lib/graphic-studio/generate"
import {
  chooseAutoLogoPlacement,
  compositeAgencyLogo,
  resolveLogoTargetWidth,
} from "@/lib/graphic-studio/logo-composite"
import { GRAPHIC_WIDTH } from "@/lib/graphic-studio/constants"
import { bufferToDataUrl, dataUrlToBuffer } from "@/lib/graphic-studio/logo-assets"
import { storeGraphicStudioImageFromDataUrl } from "@/lib/graphic-studio/store-image"
import {
  buildCampaignVisualNotes,
  layoutStyleForPostIndex,
  normalizeCampaignCreativeBrief,
} from "@/lib/weekly-campaigns/creative-brief"
import { consumeCampaignGraphicTestForceFail } from "@/lib/weekly-campaigns/graphic-test-hooks"
import { assessCampaignLogoVisibility } from "@/lib/weekly-campaigns/logo-visibility"
import {
  SAFERU_CAMPAIGN_LOGO_PATH,
  type CampaignLogoPlacement,
  type CampaignLogoSize,
  type CampaignLogoSource,
  type WeeklyCampaign,
  type WeeklyCampaignPost,
} from "@/lib/weekly-campaigns/types"

export {
  __campaignGraphicForceFailForTests,
  __campaignGraphicResetTestHooks,
} from "@/lib/weekly-campaigns/graphic-test-hooks"

export type CampaignGraphicResult = {
  ok: true
  brandedImageUrl: string
  unbrandedImageUrl: string | null
  logoPlacement: CampaignLogoPlacement
  logoPlacementResolved: "bottom-left" | "bottom-right"
  logoSize: CampaignLogoSize
  /** True when SaferU branding is present on the final image. */
  logoComposited: true
  /** How branding was finalized — prefer ai_reference. */
  logoSource: CampaignLogoSource
  generationModel?: string
  qaPassed?: boolean
  reviewWarning?: string | null
  logoVisibilityReason?: string
} | {
  ok: false
  reason: string
  detail: string
}

async function loadSaferuLogoBuffer(): Promise<Buffer> {
  const publicDir = path.resolve(process.cwd(), "public")
  const filePath = path.resolve(publicDir, SAFERU_CAMPAIGN_LOGO_PATH.replace(/^\/+/, ""))
  if (!filePath.startsWith(publicDir + path.sep) && filePath !== publicDir) {
    throw new Error("Invalid SaferU logo path")
  }
  return readFile(filePath)
}

type SharedGenOpts = {
  campaign: WeeklyCampaign
  post: WeeklyCampaignPost
  visualNotes: string
  reserveCorner: "bottom-left" | "bottom-right"
}

const STRONGER_LOGO_REVISION =
  "CRITICAL BRANDING REVISION: The previous attempt omitted or distorted the SaferU logo. " +
  "You MUST incorporate the attached official SaferU logo image into the design at the " +
  "preferred bottom corner. Logo must be clearly visible and readable (~14–18% of width), " +
  "high contrast against the background, correct proportions (scale only — do not stretch/warp), " +
  "with reserved clear space so text and subjects do not cover it. Professional brand placement only — " +
  "bottom-left OR bottom-right. Do not invent a fake logo; use the attached SaferU mark exactly."

/**
 * Campaign graphic adapter — Graphic Studio methodology (AI-embedded logo):
 * 1) Attach official SaferU logo as visual reference (same images.edit path as GS)
 * 2) Instruct placement (bottom L/R, visible, contrast, proportions, reserve space)
 * 3) Visually inspect logo visibility
 * 4) If AI omitted/distorted → regenerate once with stronger branding instructions
 * 5) Last resort only: programmatic composite WITH clear flag (prefer AI regen; never silent)
 *
 * Customer Graphic Studio is unchanged: it never sets campaign flags / this adapter.
 */
export async function generateCampaignSafetyGraphic(opts: {
  campaign: WeeklyCampaign
  post: WeeklyCampaignPost
  logoPlacement?: CampaignLogoPlacement
  logoSize?: CampaignLogoSize
  revisionInstructions?: string
  /** Batch weekLabel / createdAt for holiday-year date context. */
  weekLabel?: string | null
  createdAt?: string | null
  /**
   * @deprecated Preview force-fail header removed before Production.
   * Kept as a no-op parameter so callers compile; only NODE_ENV=test hooks work.
   */
  forceProviderFailure?: boolean
  /**
   * Allow last-resort sharp composite when AI branding fails twice.
   * Default true so generation does not brick; result is flagged clearly.
   */
  allowProgrammaticLastResort?: boolean
}): Promise<CampaignGraphicResult> {
  if (consumeCampaignGraphicTestForceFail()) {
    return {
      ok: false,
      reason: "simulated_provider_failure",
      detail: "Simulated provider failure for campaign recovery tests",
    }
  }
  void opts.forceProviderFailure

  const placement: CampaignLogoPlacement =
    opts.logoPlacement ||
    opts.post.logoPlacement ||
    opts.campaign.defaultLogoPlacement ||
    "auto"
  const logoSize: CampaignLogoSize =
    opts.logoSize || opts.post.logoSize || opts.campaign.defaultLogoSize || "medium"

  const brief = normalizeCampaignCreativeBrief({
    ...opts.campaign,
    weekLabel: opts.weekLabel,
    createdAt: opts.createdAt,
  })
  const reserveCorner =
    placement === "auto"
      ? opts.post.logoPlacementResolved || "bottom-right"
      : placement
  const postIndex = Math.max(
    0,
    opts.campaign.posts.findIndex((p) => p.id === opts.post.id)
  )
  const baseRevision =
    opts.revisionInstructions?.trim() || opts.post.revisionInstructions?.trim() || ""
  const visualNotes = buildCampaignVisualNotes({
    brief,
    campaignTitle: opts.campaign.title,
    whyThisWeek: opts.campaign.whyThisWeek,
    logoPlacement: reserveCorner,
    revisionInstructions: baseRevision || undefined,
    weekLabel: opts.weekLabel,
    createdAt: opts.createdAt,
    layoutStyleHint: layoutStyleForPostIndex(postIndex),
  })

  let logoBuffer: Buffer
  try {
    logoBuffer = await loadSaferuLogoBuffer()
  } catch {
    return {
      ok: false,
      reason: "logo_missing",
      detail: "SaferU logo asset could not be loaded for branding",
    }
  }

  const shared: SharedGenOpts = {
    campaign: opts.campaign,
    post: opts.post,
    visualNotes,
    reserveCorner,
  }

  // --- Attempt 1: AI + official SaferU logo reference (Graphic Studio path) ---
  const first = await tryAiLogoReferencePath({
    ...shared,
    logoBuffer,
    logoSize,
    placement,
  })
  if (first) return first

  // --- Attempt 2: AI regen with stronger branding instructions (no sharp overlay) ---
  console.warn(
    "[weekly-campaigns] AI logo not clearly visible; regenerating with stronger branding instructions"
  )
  const strongerNotes = buildCampaignVisualNotes({
    brief,
    campaignTitle: opts.campaign.title,
    whyThisWeek: opts.campaign.whyThisWeek,
    logoPlacement: reserveCorner,
    revisionInstructions: [baseRevision, STRONGER_LOGO_REVISION].filter(Boolean).join("\n"),
    weekLabel: opts.weekLabel,
    createdAt: opts.createdAt,
    layoutStyleHint: layoutStyleForPostIndex(postIndex),
  })
  const second = await tryAiLogoReferencePath({
    ...shared,
    visualNotes: strongerNotes,
    logoBuffer,
    logoSize,
    placement,
  })
  if (second) return second

  // --- Last resort: programmatic composite (explicit flag — prefer AI regen) ---
  const allowFallback = opts.allowProgrammaticLastResort !== false
  if (!allowFallback) {
    return {
      ok: false,
      reason: "logo_visibility_failed",
      detail:
        "AI did not embed a clearly visible SaferU logo after regenerate. Retry generation — programmatic website overlay is disabled for this request.",
    }
  }

  console.warn(
    "[weekly-campaigns] AI logo regenerate still weak; applying LAST-RESORT programmatic composite (flagged)"
  )
  return programmaticCompositePath({
    ...shared,
    visualNotes: strongerNotes,
    logoBuffer,
    logoSize,
    placement,
    lastResort: true,
  })
}

async function tryAiLogoReferencePath(opts: SharedGenOpts & {
  logoBuffer: Buffer
  logoSize: CampaignLogoSize
  placement: CampaignLogoPlacement
}): Promise<CampaignGraphicResult | null> {
  const graphic = await generateSafetyGraphic({
    approvedHeadline: opts.post.headline,
    approvedMessage: opts.post.message,
    messageFormat: opts.post.messageFormat,
    visualConcept: opts.post.visualConcept,
    importantVisualDetails: opts.post.importantVisualDetails,
    visualNotes: opts.visualNotes,
    style: "Let SaferU Decide",
    // Official SaferU logo — same reference path Graphic Studio uses for agency logos.
    agencyLogoUrl: SAFERU_CAMPAIGN_LOGO_PATH,
    topic: opts.post.topic,
    audience: "General Community",
    reserveBrandCorner: null,
    logoCorner: opts.reserveCorner,
  })

  if (!graphic.ok) return null

  const buffer = dataUrlToBuffer(graphic.data.imageDataUrl)
  if (!buffer) return null

  const visibility = await assessCampaignLogoVisibility({
    artwork: buffer,
    officialLogo: opts.logoBuffer,
    placement: opts.reserveCorner,
    size: opts.logoSize,
  })

  const qaLogoOk =
    graphic.data.qaPassed !== false ||
    !(graphic.data.qaIssues || []).some((i) => /logo/i.test(i))

  if (!visibility.visible || !qaLogoOk) {
    console.warn(
      `[weekly-campaigns] AI logo reference not clearly visible (${visibility.reason}); will regenerate or last-resort`
    )
    return null
  }

  // AI placed a clearly visible SaferU logo — do NOT also paste.
  const idBase = `${opts.campaign.id}-${opts.post.id}-${Date.now().toString(36)}`
  const brandedStored = await storeGraphicStudioImageFromDataUrl(
    `${idBase}-branded`,
    bufferToDataUrl(buffer)
  )

  return {
    ok: true,
    brandedImageUrl: brandedStored.url,
    unbrandedImageUrl: null,
    logoPlacement: opts.placement,
    logoPlacementResolved: opts.reserveCorner,
    logoSize: opts.logoSize,
    logoComposited: true,
    logoSource: "ai_reference",
    generationModel: graphic.data.generationModel,
    qaPassed: graphic.data.qaPassed,
    reviewWarning: graphic.data.reviewWarning,
    logoVisibilityReason: visibility.reason,
  }
}

async function programmaticCompositePath(opts: SharedGenOpts & {
  logoBuffer: Buffer
  logoSize: CampaignLogoSize
  placement: CampaignLogoPlacement
  lastResort?: boolean
}): Promise<CampaignGraphicResult> {
  const graphic = await generateSafetyGraphic({
    approvedHeadline: opts.post.headline,
    approvedMessage: opts.post.message,
    messageFormat: opts.post.messageFormat,
    visualConcept: opts.post.visualConcept,
    importantVisualDetails: opts.post.importantVisualDetails,
    visualNotes: opts.visualNotes,
    style: "Let SaferU Decide",
    // No AI logo — reserve corner and composite after (last-resort path only).
    agencyLogoUrl: null,
    topic: opts.post.topic,
    audience: "General Community",
    reserveBrandCorner: opts.reserveCorner,
  })

  if (!graphic.ok) {
    return {
      ok: false,
      reason: graphic.reason || "graphic_failed",
      detail: graphic.detail || "Graphic generation failed",
    }
  }

  const unbrandedBuffer = dataUrlToBuffer(graphic.data.imageDataUrl)
  if (!unbrandedBuffer) {
    return {
      ok: false,
      reason: "invalid_image",
      detail: "Generated graphic could not be decoded",
    }
  }

  const targetW = resolveLogoTargetWidth(GRAPHIC_WIDTH, opts.logoSize)
  const resolved =
    opts.placement === "auto"
      ? await chooseAutoLogoPlacement(
          unbrandedBuffer,
          targetW,
          Math.round(targetW * 0.45),
          45
        )
      : opts.placement === "bottom-left" || opts.placement === "bottom-right"
        ? opts.placement
        : opts.reserveCorner

  const brandedBuffer = await compositeAgencyLogo(unbrandedBuffer, opts.logoBuffer, {
    placement: resolved,
    size: opts.logoSize,
    contrastTreatment: true,
  })

  const visibility = await assessCampaignLogoVisibility({
    artwork: brandedBuffer,
    officialLogo: opts.logoBuffer,
    placement: resolved,
    size: opts.logoSize,
  })
  if (!visibility.visible) {
    console.warn(
      `[weekly-campaigns] Last-resort programmatic logo visibility weak (${visibility.reason}); shipping flagged composite`
    )
  }

  const idBase = `${opts.campaign.id}-${opts.post.id}-${Date.now().toString(36)}`
  const [unbrandedStored, brandedStored] = await Promise.all([
    storeGraphicStudioImageFromDataUrl(
      `${idBase}-base`,
      bufferToDataUrl(unbrandedBuffer)
    ),
    storeGraphicStudioImageFromDataUrl(
      `${idBase}-branded`,
      bufferToDataUrl(brandedBuffer)
    ),
  ])

  return {
    ok: true,
    brandedImageUrl: brandedStored.url,
    unbrandedImageUrl: unbrandedStored.url,
    logoPlacement: opts.placement,
    logoPlacementResolved: resolved,
    logoSize: opts.logoSize,
    logoComposited: true,
    logoSource: opts.lastResort
      ? "programmatic_composite_last_resort"
      : "programmatic_composite_last_resort",
    generationModel: graphic.data.generationModel,
    qaPassed: graphic.data.qaPassed,
    reviewWarning:
      graphic.data.reviewWarning ||
      "LAST_RESORT_PROGRAMMATIC_LOGO: website composited SaferU logo because AI embedding failed twice. Prefer Retry for AI-embedded branding.",
    logoVisibilityReason: visibility.reason,
  }
}

/**
 * @deprecated Prefer AI regenerate. Re-composite only for emergency recovery of
 * an existing unbranded base — callers must surface the last-resort flag.
 */
export async function rebrandCampaignGraphic(opts: {
  unbrandedImageUrl: string
  logoPlacement: CampaignLogoPlacement
  logoSize?: CampaignLogoSize
  storageId: string
}): Promise<
  | {
      ok: true
      brandedImageUrl: string
      logoPlacementResolved: "bottom-left" | "bottom-right"
      logoSize: CampaignLogoSize
      logoSource: "programmatic_composite_last_resort"
    }
  | { ok: false; detail: string }
> {
  try {
    let unbranded: Buffer
    if (opts.unbrandedImageUrl.startsWith("/")) {
      const publicDir = path.resolve(process.cwd(), "public")
      const filePath = path.resolve(publicDir, opts.unbrandedImageUrl.replace(/^\/+/, ""))
      if (!filePath.startsWith(publicDir + path.sep)) {
        return { ok: false, detail: "Invalid unbranded image path" }
      }
      unbranded = await readFile(filePath)
    } else if (
      opts.unbrandedImageUrl.startsWith("http://") ||
      opts.unbrandedImageUrl.startsWith("https://")
    ) {
      const res = await fetch(opts.unbrandedImageUrl)
      if (!res.ok) return { ok: false, detail: "Could not load unbranded graphic" }
      unbranded = Buffer.from(await res.arrayBuffer())
    } else {
      return { ok: false, detail: "Unsupported unbranded image URL" }
    }

    const logo = await loadSaferuLogoBuffer()
    const logoSize = opts.logoSize || "medium"
    const targetW = resolveLogoTargetWidth(GRAPHIC_WIDTH, logoSize)
    const resolved =
      opts.logoPlacement === "auto"
        ? await chooseAutoLogoPlacement(
            unbranded,
            targetW,
            Math.round(targetW * 0.45),
            45
          )
        : opts.logoPlacement

    const branded = await compositeAgencyLogo(unbranded, logo, {
      placement: resolved,
      size: logoSize,
      contrastTreatment: true,
    })
    const stored = await storeGraphicStudioImageFromDataUrl(
      `${opts.storageId}-rebrand-${Date.now().toString(36)}`,
      bufferToDataUrl(branded)
    )
    return {
      ok: true,
      brandedImageUrl: stored.url,
      logoPlacementResolved: resolved,
      logoSize,
      logoSource: "programmatic_composite_last_resort",
    }
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Error ? err.message : "Rebrand failed",
    }
  }
}
