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
import { bufferToDataUrl, dataUrlToBuffer, loadLogoAsset } from "@/lib/graphic-studio/logo-assets"
import { reviseSafetyGraphicBuffer } from "@/lib/graphic-studio/revise-image"
import {
  layoutStyleForPostIndex,
  normalizeCampaignCreativeBrief,
} from "@/lib/weekly-campaigns/creative-brief"
import { campaignImageModel } from "@/lib/weekly-campaigns/campaign-models"
import { inspectCampaignGraphic } from "@/lib/weekly-campaigns/visual-qa"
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
  visualQaModel?: string
  corrections?: number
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
const CAMPAIGN_GRAPHIC_DEADLINE_MS = 120_000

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

  const logoSize: CampaignLogoSize =
    opts.logoSize || opts.post.logoSize || opts.campaign.defaultLogoSize || "medium"
  const postIndex = Math.max(
    0,
    opts.campaign.posts.findIndex((post) => post.id === opts.post.id)
  )
  const requested = opts.logoPlacement || opts.post.logoPlacement || opts.campaign.defaultLogoPlacement
  const reserveCorner: "bottom-left" | "bottom-right" =
    requested === "bottom-left" || requested === "bottom-right"
      ? requested
      : postIndex % 2 === 0
        ? "bottom-right"
        : "bottom-left"

  const logo = await loadLogoAsset(SAFERU_CAMPAIGN_LOGO_PATH)
  if (!logo) {
    return {
      ok: false,
      reason: "logo_missing",
      detail: "SaferU logo asset could not be loaded for branding",
    }
  }
  const logoBuffer = await loadSaferuLogoBuffer()
  const brief = normalizeCampaignCreativeBrief({
    ...opts.campaign,
    weekLabel: opts.weekLabel,
    createdAt: opts.createdAt,
  })
  const revision =
    opts.revisionInstructions?.trim() || opts.post.revisionInstructions?.trim() || ""
  const visualNotes = [
    `TYPE SIZE: The headline and the full on-graphic safety message must be large enough to read on a phone without zooming. The message cannot be small print, a footnote, or fine type. Use a high-contrast text block that takes a substantial part of the graphic.`,
    `SAFETY FOCUS: Show the specific safety action in the headline and message. The picture must teach that action. Do not make a decorative poster, advertisement, or generic seasonal scene.`,
    `CAMPAIGN: ${opts.campaign.title}`,
    `WHY THIS WEEK: ${opts.campaign.whyThisWeek}`,
    `SEASON: ${brief.holidaySeasonalContext}`,
    `AUDIENCE: ${opts.campaign.agencyAudience || "general public safety agencies"}`,
    `VISUAL IDENTITY: ${brief.visualIdentity}`,
    `PALETTE: ${brief.palette}`,
    `SETTING: ${brief.setting}`,
    `THIS POST STYLE: ${layoutStyleForPostIndex(postIndex)}`,
    brief.motifs.length ? `MOTIFS: ${brief.motifs.slice(0, 5).join("; ")}` : "",
    `LOGO: place the attached official SaferU logo in the ${reserveCorner} corner. Keep it readable, correctly proportioned, and free of any colored square, plate, or backdrop.`,
    `AVOID: commercial logos, invented badges, cropped type.`,
    revision ? `REVISION: ${revision}` : "",
  ]
    .filter(Boolean)
    .join("\n")
  const visualConcept = [
    opts.post.visualConcept?.trim() || opts.post.topic?.trim() || opts.post.headline,
    `Show this safety action clearly: ${opts.post.headline}. ${opts.post.message}`,
    `Set both the headline and the full message in large phone-readable type. Do not use small print.`,
    `Campaign context: ${opts.campaign.title}. ${brief.holidaySeasonalContext}`,
  ].join(" ")

  const graphic = await generateSafetyGraphic({
    approvedHeadline: opts.post.headline,
    approvedMessage: opts.post.message,
    messageFormat: opts.post.messageFormat,
    visualConcept,
    importantVisualDetails: opts.post.importantVisualDetails,
    visualNotes,
    style: "Let SaferU Decide",
    agencyLogoUrl: SAFERU_CAMPAIGN_LOGO_PATH,
    topic: opts.post.topic,
    audience: "General Community",
    deadlineMs: CAMPAIGN_GRAPHIC_DEADLINE_MS,
    logoCorner: reserveCorner,
    imageModel: campaignImageModel(),
    expectedLogoName: "SaferU",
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

  let buffer = dataUrlToBuffer(graphic.data.imageDataUrl)
  if (!buffer) {
    return { ok: false, reason: "invalid_image", detail: "Generated graphic could not be decoded" }
  }
  let corrections = graphic.data.correctionsAttempted || 0
  let logoSource: CampaignLogoSource = "ai_reference"
  let reviewWarning = graphic.data.reviewWarning || null

  let inspection = await inspectCampaignGraphic({
    artwork: buffer,
    headline: opts.post.headline,
    message: opts.post.message,
    officialLogo: logoBuffer,
    placement: reserveCorner,
  })

  if (!inspection.passed) {
    const revised = await reviseSafetyGraphicBuffer({
      currentBuffer: buffer,
      editRequest: `Correct the SaferU logo and readability. ${inspection.issues.join(" ")} Place the supplied official logo once in the ${reserveCorner} corner, clearly visible, with no colored square behind it. Keep the approved headline and message.`,
      approvedHeadline: opts.post.headline,
      approvedMessage: opts.post.message,
      logo,
    })
    corrections += 1
    if (revised.ok && revised.data.buffer) {
      buffer = revised.data.buffer
      if (buffer) {
        inspection = await inspectCampaignGraphic({
          artwork: buffer,
          headline: opts.post.headline,
          message: opts.post.message,
          officialLogo: logoBuffer,
          placement: reserveCorner,
        })
      }
    }
  }

  if (!inspection.passed) {
    buffer = await compositeAgencyLogo(buffer, logoBuffer, {
      placement: reserveCorner,
      size: logoSize,
      contrastTreatment: false,
    })
    logoSource = "programmatic_composite_last_resort"
    inspection = await inspectCampaignGraphic({
      artwork: buffer,
      headline: opts.post.headline,
      message: opts.post.message,
      officialLogo: logoBuffer,
      placement: reserveCorner,
    })
    reviewWarning =
      reviewWarning ||
      "The official SaferU logo was placed from the original file after the image model did not reproduce it clearly."
  }

  if (!inspection.passed) {
    const logoProblem = inspection.issues.some((issue) => /logo|brand/i.test(issue))
    if (logoSource !== "programmatic_composite_last_resort" || logoProblem) {
      return {
        ok: false,
        reason: "logo_visibility_failed",
        detail: inspection.issues.join(" ") || "The SaferU logo was not clearly visible.",
      }
    }
    reviewWarning = inspection.issues.join("; ")
  }

  const idBase = `${opts.campaign.id}-${opts.post.id}-${Date.now().toString(36)}`
  const brandedStored = await storeGraphicStudioImageFromDataUrl(
    `${idBase}-branded`,
    bufferToDataUrl(buffer)
  )

  return {
    ok: true,
    brandedImageUrl: brandedStored.url,
    unbrandedImageUrl: null,
    logoPlacement: reserveCorner,
    logoPlacementResolved: reserveCorner,
    logoSize,
    logoComposited: true,
    logoSource,
    generationModel: graphic.data.generationModel,
    visualQaModel: inspection.model,
    corrections,
    qaPassed: graphic.data.qaPassed && inspection.passed,
    reviewWarning,
    logoVisibilityReason: inspection.issues.join("; ") || inspection.model,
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
