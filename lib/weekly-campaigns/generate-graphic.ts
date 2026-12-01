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
import {
  SAFERU_CAMPAIGN_LOGO_PATH,
  type CampaignLogoPlacement,
  type CampaignLogoSize,
  type WeeklyCampaign,
  type WeeklyCampaignPost,
} from "@/lib/weekly-campaigns/types"

export type CampaignGraphicResult = {
  ok: true
  brandedImageUrl: string
  unbrandedImageUrl: string
  logoPlacement: CampaignLogoPlacement
  logoPlacementResolved: "bottom-left" | "bottom-right"
  logoSize: CampaignLogoSize
  logoComposited: true
  generationModel?: string
  qaPassed?: boolean
  reviewWarning?: string | null
} | {
  ok: false
  reason: string
  detail: string
}

/**
 * Test-only failure injection. Honored only when NODE_ENV=test so Production
 * and Preview production paths cannot accidentally trip it.
 */
let testForceFailRemaining = 0

function inAutomatedTestRuntime(): boolean {
  return process.env.NODE_ENV === "test" || Boolean(process.env.NODE_TEST)
}

export function __campaignGraphicForceFailForTests(count = 1): void {
  if (!inAutomatedTestRuntime()) return
  testForceFailRemaining = Math.max(0, count)
}

export function __campaignGraphicResetTestHooks(): void {
  testForceFailRemaining = 0
}

async function loadSaferuLogoBuffer(): Promise<Buffer> {
  const publicDir = path.resolve(process.cwd(), "public")
  const filePath = path.resolve(publicDir, SAFERU_CAMPAIGN_LOGO_PATH.replace(/^\/+/, ""))
  if (!filePath.startsWith(publicDir + path.sep) && filePath !== publicDir) {
    throw new Error("Invalid SaferU logo path")
  }
  return readFile(filePath)
}

/**
 * Campaign-specific graphic adapter.
 * - Injects campaign creative brief into visualNotes
 * - Generates WITHOUT AI-drawn logo (agencyLogoUrl null)
 * - Programmatically composites SaferU logo bottom-left OR bottom-right
 * - Stores both unbranded base and branded final when practical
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
   * Preview-only: force a provider failure without calling the image API.
   * Ignored unless VERCEL_ENV=preview.
   */
  forceProviderFailure?: boolean
}): Promise<CampaignGraphicResult> {
  if (inAutomatedTestRuntime() && testForceFailRemaining > 0) {
    testForceFailRemaining -= 1
    return {
      ok: false,
      reason: "simulated_provider_failure",
      detail: "Simulated provider failure for campaign recovery tests",
    }
  }
  // Preview / automated-test only — never Production.
  if (
    opts.forceProviderFailure &&
    process.env.VERCEL_ENV !== "production" &&
    (process.env.VERCEL_ENV === "preview" || inAutomatedTestRuntime())
  ) {
    return {
      ok: false,
      reason: "simulated_provider_failure",
      detail: "Simulated provider failure for campaign recovery tests",
    }
  }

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
  // Reserve preferred corner; auto resolves after generation from unbranded art.
  const reserveCorner =
    placement === "auto"
      ? opts.post.logoPlacementResolved || "bottom-right"
      : placement
  const postIndex = Math.max(
    0,
    opts.campaign.posts.findIndex((p) => p.id === opts.post.id)
  )
  const visualNotes = buildCampaignVisualNotes({
    brief,
    campaignTitle: opts.campaign.title,
    whyThisWeek: opts.campaign.whyThisWeek,
    logoPlacement: reserveCorner,
    revisionInstructions:
      opts.revisionInstructions?.trim() || opts.post.revisionInstructions?.trim(),
    weekLabel: opts.weekLabel,
    createdAt: opts.createdAt,
    layoutStyleHint: layoutStyleForPostIndex(postIndex),
  })

  // Skip AI logo path entirely — programmatic composite is mandatory for campaigns.
  const graphic = await generateSafetyGraphic({
    approvedHeadline: opts.post.headline,
    approvedMessage: opts.post.message,
    messageFormat: opts.post.messageFormat,
    visualConcept: opts.post.visualConcept,
    importantVisualDetails: opts.post.importantVisualDetails,
    visualNotes,
    style: "Let SaferU Decide",
    agencyLogoUrl: null,
    topic: opts.post.topic,
    audience: "General Community",
    reserveBrandCorner: reserveCorner,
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

  const targetW = resolveLogoTargetWidth(GRAPHIC_WIDTH, logoSize)
  const resolved =
    placement === "auto"
      ? await chooseAutoLogoPlacement(
          unbrandedBuffer,
          targetW,
          Math.round(targetW * 0.45),
          45
        )
      : placement

  const brandedBuffer = await compositeAgencyLogo(unbrandedBuffer, logoBuffer, {
    placement: resolved,
    size: logoSize,
    contrastTreatment: true,
  })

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
    logoPlacement: placement,
    logoPlacementResolved: resolved,
    logoSize,
    logoComposited: true,
    generationModel: graphic.data.generationModel,
    qaPassed: graphic.data.qaPassed,
    reviewWarning: graphic.data.reviewWarning,
  }
}

/**
 * Re-composite an existing unbranded base with a new logo placement/size (no AI regen).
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
    }
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Error ? err.message : "Rebrand failed",
    }
  }
}
