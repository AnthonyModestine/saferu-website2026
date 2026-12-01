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
import { bufferToDataUrl, loadLogoAsset } from "@/lib/graphic-studio/logo-assets"
import { storeGraphicStudioImageFromDataUrl } from "@/lib/graphic-studio/store-image"
import { consumeCampaignGraphicTestForceFail } from "@/lib/weekly-campaigns/graphic-test-hooks"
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

/**
 * One Graphic Studio generation per post — same function, same logo edit path,
 * same prompt. Stay under the serverless limit so the next post can start.
 */
const CAMPAIGN_GRAPHIC_DEADLINE_MS = 180_000

/**
 * Weekly Campaigns graphic = Graphic Studio output.
 * Official SaferU logo is attached the same way a department logo is attached
 * in Graphic Studio (images.edit reference). No second regeneration, no
 * visibility reject, and no website logo paste.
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
  void opts.allowProgrammaticLastResort
  void opts.weekLabel
  void opts.createdAt

  const placement: CampaignLogoPlacement =
    opts.logoPlacement ||
    opts.post.logoPlacement ||
    opts.campaign.defaultLogoPlacement ||
    "bottom-right"
  const logoSize: CampaignLogoSize =
    opts.logoSize || opts.post.logoSize || opts.campaign.defaultLogoSize || "medium"
  // Graphic Studio always places the attached agency logo bottom-right.
  const reserveCorner: "bottom-left" | "bottom-right" = "bottom-right"

  const logo = await loadLogoAsset(SAFERU_CAMPAIGN_LOGO_PATH)
  if (!logo) {
    return {
      ok: false,
      reason: "logo_missing",
      detail: "SaferU logo asset could not be loaded for branding",
    }
  }

  const revision =
    opts.revisionInstructions?.trim() || opts.post.revisionInstructions?.trim() || ""
  const visualConcept =
    opts.post.visualConcept?.trim() || opts.post.topic?.trim() || opts.post.headline

  const graphic = await generateSafetyGraphic({
    approvedHeadline: opts.post.headline,
    approvedMessage: opts.post.message,
    messageFormat: opts.post.messageFormat,
    visualConcept,
    importantVisualDetails: opts.post.importantVisualDetails,
    visualNotes: revision,
    style: "Let SaferU Decide",
    agencyLogoUrl: SAFERU_CAMPAIGN_LOGO_PATH,
    topic: opts.post.topic,
    audience: "General Community",
    deadlineMs: CAMPAIGN_GRAPHIC_DEADLINE_MS,
  })

  if (!graphic.ok) {
    return {
      ok: false,
      reason: graphic.reason || "graphic_failed",
      detail: graphic.detail || "Graphic generation failed",
    }
  }

  if (!graphic.data.logoApplied || !graphic.data.imageDataUrl) {
    return {
      ok: false,
      reason: "logo_missing",
      detail: "Graphic Studio did not receive the official SaferU logo.",
    }
  }

  const idBase = `${opts.campaign.id}-${opts.post.id}-${Date.now().toString(36)}`
  const brandedStored = await storeGraphicStudioImageFromDataUrl(
    `${idBase}-branded`,
    graphic.data.imageDataUrl
  )

  return {
    ok: true,
    brandedImageUrl: brandedStored.url,
    unbrandedImageUrl: null,
    logoPlacement: placement === "bottom-left" ? "bottom-right" : placement,
    logoPlacementResolved: reserveCorner,
    logoSize,
    logoComposited: true,
    logoSource: "ai_reference",
    generationModel: graphic.data.generationModel,
    qaPassed: graphic.data.qaPassed,
    reviewWarning: graphic.data.reviewWarning,
    logoVisibilityReason: "graphic_studio_logo_reference",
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
      contrastTreatment: false,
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
