import "server-only"

import { getSharp } from "@/lib/graphic-studio/sharp"
import {
  GRAPHIC_HEIGHT,
  GRAPHIC_WIDTH,
  LOGO_MARGIN_BOTTOM,
  LOGO_MARGIN_RIGHT,
} from "@/lib/graphic-studio/constants"
import {
  LOGO_MARGIN_LEFT,
  getVisibleLogoBounds,
  resolveLogoTargetWidth,
  type LogoCompositeSize,
} from "@/lib/graphic-studio/logo-composite"

export type CampaignLogoVisibility = {
  /** True when the expected corner shows a clearly visible logo-sized mark. */
  visible: boolean
  /** Why the check passed or failed (admin/debug; no secrets). */
  reason: string
  /** Edge density score in the logo zone (higher = more structure). */
  edgeDensity: number
  /** Mean absolute difference vs official logo template (lower = closer). */
  templateDiff: number | null
}

/**
 * Visually inspect whether a SaferU logo is clearly present in the expected
 * bottom corner — not just that "something" occupies pixels.
 *
 * Heuristics:
 * 1) Corner region must have enough edge structure (not a flat empty box).
 * 2) When possible, compare against a resized official logo template; if the
 *    alpha-weighted difference is low, treat as a strong pass.
 */
export async function assessCampaignLogoVisibility(opts: {
  artwork: Buffer
  officialLogo: Buffer
  placement: "bottom-left" | "bottom-right"
  size?: LogoCompositeSize
}): Promise<CampaignLogoVisibility> {
  const sharp = await getSharp()
  const size = opts.size || "medium"
  const targetW = resolveLogoTargetWidth(GRAPHIC_WIDTH, size)
  const bounds = await getVisibleLogoBounds(opts.officialLogo)
  const aspect = bounds.height / Math.max(1, bounds.width)
  const boxW = Math.min(targetW + 24, Math.round(GRAPHIC_WIDTH * 0.28))
  const boxH = Math.min(
    Math.round(targetW * aspect) + 28,
    Math.round(GRAPHIC_HEIGHT * 0.28)
  )

  const left =
    opts.placement === "bottom-left"
      ? LOGO_MARGIN_LEFT
      : GRAPHIC_WIDTH - LOGO_MARGIN_RIGHT - boxW
  const top = GRAPHIC_HEIGHT - LOGO_MARGIN_BOTTOM - boxH
  const clampedLeft = Math.max(0, Math.min(left, GRAPHIC_WIDTH - 1))
  const clampedTop = Math.max(0, Math.min(top, GRAPHIC_HEIGHT - 1))
  const w = Math.min(boxW, GRAPHIC_WIDTH - clampedLeft)
  const h = Math.min(boxH, GRAPHIC_HEIGHT - clampedTop)

  const region = await sharp(opts.artwork)
    .extract({ left: clampedLeft, top: clampedTop, width: w, height: h })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })

  const edgeDensity = edgeDensityFromRgba(region.data, region.info.width, region.info.height)

  // Soft fail: nearly empty / flat corner — logo not visibly present.
  if (edgeDensity < 0.035) {
    return {
      visible: false,
      reason: "logo_corner_too_flat",
      edgeDensity,
      templateDiff: null,
    }
  }

  let templateDiff: number | null = null
  try {
    const trimmed = await sharp(opts.officialLogo)
      .extract({
        left: bounds.left,
        top: bounds.top,
        width: bounds.width,
        height: bounds.height,
      })
      .resize({
        width: Math.max(8, Math.round(w * 0.72)),
        height: Math.max(8, Math.round(h * 0.72)),
        fit: "inside",
      })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })

    templateDiff = alphaWeightedDiff(
      region.data,
      region.info.width,
      region.info.height,
      trimmed.data,
      trimmed.info.width,
      trimmed.info.height
    )

    // Strong pass: corner closely matches official logo silhouette/colors.
    if (templateDiff <= 48 && edgeDensity >= 0.04) {
      return {
        visible: true,
        reason: "logo_template_match",
        edgeDensity,
        templateDiff,
      }
    }

    // Medium: enough structure + not wildly different from template.
    if (templateDiff <= 92 && edgeDensity >= 0.055) {
      return {
        visible: true,
        reason: "logo_visible_structure",
        edgeDensity,
        templateDiff,
      }
    }

    // High structure but poor template match — likely distorted / wrong mark.
    if (edgeDensity >= 0.09 && templateDiff > 110) {
      return {
        visible: false,
        reason: "logo_distorted_or_wrong",
        edgeDensity,
        templateDiff,
      }
    }
  } catch {
    // Fall through to edge-density-only judgment.
  }

  if (edgeDensity >= 0.07) {
    return {
      visible: true,
      reason: "logo_corner_structured",
      edgeDensity,
      templateDiff,
    }
  }

  return {
    visible: false,
    reason: "logo_not_clearly_visible",
    edgeDensity,
    templateDiff,
  }
}

function edgeDensityFromRgba(data: Buffer, width: number, height: number): number {
  if (width < 3 || height < 3) return 0
  let edges = 0
  let samples = 0
  for (let y = 1; y < height - 1; y += 2) {
    for (let x = 1; x < width - 1; x += 2) {
      const i = (y * width + x) * 4
      const luma =
        0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!
      const right =
        0.2126 * data[i + 4]! +
        0.7152 * data[i + 5]! +
        0.0722 * data[i + 6]!
      const below =
        0.2126 * data[i + width * 4]! +
        0.7152 * data[i + width * 4 + 1]! +
        0.0722 * data[i + width * 4 + 2]!
      const grad = Math.abs(luma - right) + Math.abs(luma - below)
      if (grad > 28) edges += 1
      samples += 1
    }
  }
  return samples > 0 ? edges / samples : 0
}

/**
 * Place the logo template centered in the region and measure mean absolute
 * RGB difference only where the template is opaque.
 */
function alphaWeightedDiff(
  region: Buffer,
  regionW: number,
  regionH: number,
  logo: Buffer,
  logoW: number,
  logoH: number
): number {
  const offsetX = Math.max(0, Math.floor((regionW - logoW) / 2))
  const offsetY = Math.max(0, Math.floor((regionH - logoH) / 2))
  let sum = 0
  let weight = 0
  for (let y = 0; y < logoH; y++) {
    for (let x = 0; x < logoW; x++) {
      const li = (y * logoW + x) * 4
      const a = logo[li + 3]!
      if (a < 40) continue
      const rx = offsetX + x
      const ry = offsetY + y
      if (rx >= regionW || ry >= regionH) continue
      const ri = (ry * regionW + rx) * 4
      const dr = Math.abs(region[ri]! - logo[li]!)
      const dg = Math.abs(region[ri + 1]! - logo[li + 1]!)
      const db = Math.abs(region[ri + 2]! - logo[li + 2]!)
      sum += ((dr + dg + db) / 3) * (a / 255)
      weight += a / 255
    }
  }
  return weight > 0 ? sum / weight : 255
}
