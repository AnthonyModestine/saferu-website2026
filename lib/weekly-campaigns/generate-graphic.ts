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
import {
  campaignPictureLean,
  normalizeCampaignCreativeBrief,
} from "@/lib/weekly-campaigns/creative-brief"
import { campaignImageModel } from "@/lib/weekly-campaigns/campaign-models"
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
  const brief = normalizeCampaignCreativeBrief({
    ...opts.campaign,
    weekLabel: opts.weekLabel,
    createdAt: opts.createdAt,
  })
  const revision =
    opts.revisionInstructions?.trim() || opts.post.revisionInstructions?.trim() || ""
  const visualNotes = [
    `DESIGN: You choose the layout and composition. For this post, lean toward ${campaignPictureLean(opts.post.id)}. A cartoon or a light joke is welcome when it teaches the lesson, such as an elf getting pulled over. A straight scene is welcome when that teaches it better. Do not make every graphic in the campaign the same kind of picture.`,
    `Do not copy one template across the campaign. This post should look like its own graphic.`,
    `TYPE SIZE: The headline and the full safety message must be large enough to read on a phone. Do not shrink the message into small print.`,
    `SAFETY FOCUS: The picture and the words are about this article, not a generic version of the lesson.`,
    `ARTICLE: ${opts.campaign.title}`,
    `ARTICLE GOAL: ${opts.campaign.summary}`,
    `WHY THIS WEEK: ${opts.campaign.whyThisWeek}`,
    `WORDS: Print the headline and message exactly. You choose how they sit. The words can teach a little more than a slogan, such as why the action matters. A resident has a couple of seconds. A couple of tips is fine. Do not overload the graphic or add tips that are not in the message. If the words include [agency name], print that placeholder. Do not replace it with a city or department. Do not print a state, city, or region, even if the article names one. Say our area when the words do.`,
    `SEASON: ${brief.holidaySeasonalContext}`,
    `AUDIENCE: ${opts.campaign.agencyAudience || "general public safety agencies"}`,
    `LOGO: place the attached SaferU wordmark once in the ${reserveCorner} corner. Recolor it — white, black, or another color that fits the picture — when that makes it easier to see. Do not put a white box or any plate behind it. Do not draw a second logo.`,
    `AVOID: commercial logos, invented badges, cropped type.`,
    revision ? `REVISION: ${revision}` : "",
  ]
    .filter(Boolean)
    .join("\n")
  const visualConcept =
    opts.post.visualConcept?.trim() || opts.post.topic?.trim() || opts.post.headline

  const graphic = await generateSafetyGraphic({
    approvedHeadline: opts.post.headline,
    approvedMessage: opts.post.message,
    messageFormat: opts.post.messageFormat,
    visualConcept,
    importantVisualDetails: opts.post.importantVisualDetails,
    visualNotes,
    style: "Choose the strongest design for this lesson",
    agencyLogoUrl: SAFERU_CAMPAIGN_LOGO_PATH,
    topic: opts.post.topic,
    audience: "General Community",
    deadlineMs: CAMPAIGN_GRAPHIC_DEADLINE_MS,
    logoCorner: reserveCorner,
    imageModel: campaignImageModel(),
    expectedLogoName: "SaferU",
    keepModelGraphic: true,
    adaptLogoColor: true,
    glanceableCopy: true,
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

  const buffer = dataUrlToBuffer(graphic.data.imageDataUrl)
  if (!buffer) {
    return { ok: false, reason: "invalid_image", detail: "Generated graphic could not be decoded" }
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
    logoSource: "ai_reference",
    generationModel: graphic.data.generationModel,
    corrections: graphic.data.correctionsAttempted || 0,
    qaPassed: graphic.data.qaPassed,
    reviewWarning: null,
    logoVisibilityReason: "model_placed_attached_logo",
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
