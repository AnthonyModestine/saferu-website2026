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
import {
  campaignPictureLean,
  normalizeCampaignCreativeBrief,
} from "@/lib/weekly-campaigns/creative-brief"
import { campaignImageModel } from "@/lib/weekly-campaigns/campaign-models"
import { storeGraphicStudioImageFromDataUrl } from "@/lib/graphic-studio/store-image"
import { consumeCampaignGraphicTestForceFail } from "@/lib/weekly-campaigns/graphic-test-hooks"
import { formatCampaignGraphicFailure } from "@/lib/weekly-campaigns/sanitize"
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
  /** How branding was finalized — prefer programmatic_composite (exact asset). */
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

/** Stay under the serverless limit so the next post can start. */
const CAMPAIGN_GRAPHIC_DEADLINE_MS = 120_000

/**
 * Weekly Campaigns graphic generation:
 * 1. OpenAI designs the safety graphic with a reserved bottom corner (no logo drawing).
 * 2. SaferU programmatically pastes the exact official `/images/saferu-logo.png`
 *    into bottom-left or bottom-right — never an AI-redrawn/edited wordmark.
 * Customer Graphic Studio is unchanged (still attaches department logos to the model).
 */
export async function generateCampaignSafetyGraphic(opts: {
  campaign: WeeklyCampaign
  post: WeeklyCampaignPost
  logoPlacement?: CampaignLogoPlacement
  logoSize?: CampaignLogoSize
  revisionInstructions?: string
  weekLabel?: string | null
  createdAt?: string | null
  forceProviderFailure?: boolean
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

  let logo: Buffer
  try {
    logo = await loadSaferuLogoBuffer()
  } catch {
    return {
      ok: false,
      reason: "logo_missing",
      detail: "SaferU logo asset could not be loaded for branding",
    }
  }

  const brief = normalizeCampaignCreativeBrief({
    ...opts.campaign,
    weekLabel: opts.weekLabel,
    createdAt: opts.createdAt,
  })
  const revision =
    opts.revisionInstructions?.trim() || opts.post.revisionInstructions?.trim() || ""
  const visualNotes = [
    `DESIGN: You choose the layout and composition. For this post, lean toward ${campaignPictureLean(opts.post.id)}. A cartoon or a light joke is welcome when it teaches the lesson. A straight scene is welcome when that teaches it better. Do not make every graphic in the campaign the same kind of picture.`,
    `Do not copy one template across the campaign. This post should look like its own graphic.`,
    `TYPE SIZE: The headline and the full safety message must be large enough to read on a phone. Do not shrink the message into small print.`,
    `SAFETY FOCUS: The picture and the words are about this article, not a generic version of the lesson.`,
    `ARTICLE: ${opts.campaign.title}`,
    `ARTICLE GOAL: ${opts.campaign.summary}`,
    `WHY THIS WEEK: ${opts.campaign.whyThisWeek}`,
    `WORDS: Print the headline and message exactly. You choose how they sit. The words can teach a little more than a slogan. A resident has a couple of seconds. Do not overload the graphic. If the words include [agency name], print that placeholder. Do not replace it with a city or department. Do not print a state, city, or region.`,
    `SEASON: ${brief.holidaySeasonalContext}`,
    `AUDIENCE: ${opts.campaign.agencyAudience || "general public safety agencies"}`,
    `BRANDING RESERVE: Leave clear empty space in the ${reserveCorner} corner for the official SaferU logo. Do NOT draw, paint, invent, or approximate any SaferU logo, wordmark, badge, or brand mark — SaferU pastes the exact logo file after you finish.`,
    `AVOID: commercial logos, invented badges, cropped type, fake SaferU branding.`,
    revision ? `REVISION: ${revision}` : "",
  ]
    .filter(Boolean)
    .join("\n")
  const visualConcept =
    opts.post.visualConcept?.trim() || opts.post.topic?.trim() || opts.post.headline

  // No agencyLogoUrl — OpenAI must not redraw the SaferU mark.
  // keepModelGraphic: deliver artwork even if vision QA is picky about the
  // reserved empty corner; SaferU pastes the exact logo next.
  // Do NOT pass expectedLogoName here — logo is not on the AI artwork yet.
  const graphic = await generateSafetyGraphic({
    approvedHeadline: opts.post.headline,
    approvedMessage: opts.post.message,
    messageFormat: opts.post.messageFormat,
    visualConcept,
    importantVisualDetails: opts.post.importantVisualDetails,
    visualNotes,
    style: "Choose the strongest design for this lesson",
    agencyLogoUrl: null,
    reserveBrandCorner: reserveCorner,
    topic: opts.post.topic,
    audience: "General Community",
    deadlineMs: CAMPAIGN_GRAPHIC_DEADLINE_MS,
    imageModel: campaignImageModel(),
    glanceableCopy: true,
    keepModelGraphic: true,
  })

  if (!graphic.ok) {
    const reason = graphic.reason || "graphic_failed"
    return {
      ok: false,
      reason,
      detail: formatCampaignGraphicFailure(reason, graphic.detail),
    }
  }
  if (!graphic.data.imageDataUrl) {
    return {
      ok: false,
      reason: "invalid_image",
      detail: "Generated graphic missing image data",
    }
  }

  const unbrandedBuffer = dataUrlToBuffer(graphic.data.imageDataUrl)
  if (!unbrandedBuffer) {
    return { ok: false, reason: "invalid_image", detail: "Generated graphic could not be decoded" }
  }

  const targetW = resolveLogoTargetWidth(GRAPHIC_WIDTH, logoSize)
  const resolved =
    requested === "auto"
      ? await chooseAutoLogoPlacement(
          unbrandedBuffer,
          targetW,
          Math.round(targetW * 0.45),
          45
        )
      : reserveCorner

  // Exact official PNG — no plate/square backdrop.
  let brandedBuffer: Buffer
  try {
    brandedBuffer = await compositeAgencyLogo(unbrandedBuffer, logo, {
      placement: resolved,
      size: logoSize,
      contrastTreatment: false,
      scrubUnderlay: true,
    })
  } catch (err) {
    console.warn(
      "[weekly-campaigns] logo composite with scrub failed; retrying without scrub:",
      err instanceof Error ? err.message : err
    )
    try {
      brandedBuffer = await compositeAgencyLogo(unbrandedBuffer, logo, {
        placement: resolved,
        size: logoSize,
        contrastTreatment: false,
        scrubUnderlay: false,
      })
    } catch (err2) {
      const detail =
        err2 instanceof Error ? err2.message : "Logo composite failed"
      return {
        ok: false,
        reason: "branding_failed",
        detail: formatCampaignGraphicFailure("branding_failed", detail),
      }
    }
  }

  const idBase = `${opts.campaign.id}-${opts.post.id}-${Date.now().toString(36)}`
  let unbrandedStored: { url: string }
  let brandedStored: { url: string }
  try {
    ;[unbrandedStored, brandedStored] = await Promise.all([
      storeGraphicStudioImageFromDataUrl(
        `${idBase}-unbranded`,
        bufferToDataUrl(unbrandedBuffer)
      ),
      storeGraphicStudioImageFromDataUrl(
        `${idBase}-branded`,
        bufferToDataUrl(brandedBuffer)
      ),
    ])
  } catch (err) {
    return {
      ok: false,
      reason: "storage_failed",
      detail: formatCampaignGraphicFailure(
        "storage_failed",
        err instanceof Error
          ? err.message
          : "Graphic was created but could not be saved. Retry this post."
      ),
    }
  }

  return {
    ok: true,
    brandedImageUrl: brandedStored.url,
    unbrandedImageUrl: unbrandedStored.url,
    logoPlacement: requested === "auto" ? "auto" : resolved,
    logoPlacementResolved: resolved,
    logoSize,
    logoComposited: true,
    logoSource: "programmatic_composite",
    generationModel: graphic.data.generationModel,
    corrections: graphic.data.correctionsAttempted || 0,
    qaPassed: graphic.data.qaPassed,
    reviewWarning: graphic.data.qaPassed
      ? null
      : "Picture delivered; SaferU pasted the official logo. Review wording if needed.",
    logoVisibilityReason: "saferu_pasted_official_logo",
  }
}

/**
 * Re-apply the exact SaferU logo to an existing unbranded base (no AI call).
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
      logoSource: "programmatic_composite"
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
      scrubUnderlay: true,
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
      logoSource: "programmatic_composite",
    }
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Error ? err.message : "Rebrand failed",
    }
  }
}
