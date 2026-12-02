import "server-only"

import { getSharp } from "@/lib/graphic-studio/sharp"
import {
  GRAPHIC_HEIGHT,
  GRAPHIC_WIDTH,
  LOGO_MARGIN_BOTTOM,
  LOGO_MARGIN_RIGHT,
  LOGO_MAX_HEIGHT,
  LOGO_MAX_WIDTH,
} from "@/lib/graphic-studio/constants"

/** Corner placement for programmatic logo overlay. */
export type LogoCompositePlacement = "bottom-right" | "bottom-left" | "auto"

/** Campaign logo scale — medium is the clearly-readable default (~14–18% width). */
export type LogoCompositeSize = "small" | "medium" | "large"

/** Mirror right margin for left-corner campaigns. */
export const LOGO_MARGIN_LEFT = LOGO_MARGIN_RIGHT

/**
 * Target visible logo width as a fraction of graphic width.
 * Sized against trimmed (non-transparent) bounds, not raw asset padding.
 */
export const LOGO_VISIBLE_WIDTH_FRACTIONS: Record<LogoCompositeSize, number> = {
  small: 0.11,
  medium: 0.16,
  large: 0.2,
}

/** Soft edge padding after sizing (px at 2048 canvas). */
const LOGO_EDGE_PAD = 56

export type VisibleLogoBounds = {
  left: number
  top: number
  width: number
  height: number
  sourceWidth: number
  sourceHeight: number
}

export type LogoCompositeOptions = {
  placement?: LogoCompositePlacement
  size?: LogoCompositeSize
  /**
   * Opt-in only. Default is NO contrast plate — a colored square/backdrop
   * behind the logo looks unprofessional. Campaigns never enable this.
   * Kept for rare legacy experiments; customer Graphic Studio also defaults off.
   */
  contrastTreatment?: boolean
  /**
   * Legacy fixed max box (customer / hybrid-poc). When true and size omitted,
   * use LOGO_MAX_WIDTH/HEIGHT constants instead of fraction sizing.
   */
  useLegacyMaxBox?: boolean
  /**
   * Cover the corner before the real logo is pasted so a logo the image
   * model drew cannot show through transparent parts of the official file.
   */
  scrubUnderlay?: boolean
}

export function resolveLogoTargetWidth(
  graphicWidth: number,
  size: LogoCompositeSize = "medium"
): number {
  return Math.round(graphicWidth * LOGO_VISIBLE_WIDTH_FRACTIONS[size])
}

/**
 * Find opaque (alpha > threshold) bounding box of a logo PNG.
 * Returns full frame if the image is fully opaque / has no alpha.
 */
export async function getVisibleLogoBounds(
  logo: Buffer,
  alphaThreshold = 16
): Promise<VisibleLogoBounds> {
  const sharp = await getSharp()
  const { data, info } = await sharp(logo)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })

  const width = info.width
  const height = info.height
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = data[(y * width + x) * 4 + 3]!
      if (alpha > alphaThreshold) {
        if (x < minX) minX = x
        if (y < minY) minY = y
        if (x > maxX) maxX = x
        if (y > maxY) maxY = y
      }
    }
  }

  if (maxX < 0 || maxY < 0) {
    return {
      left: 0,
      top: 0,
      width,
      height,
      sourceWidth: width,
      sourceHeight: height,
    }
  }

  return {
    left: minX,
    top: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
    sourceWidth: width,
    sourceHeight: height,
  }
}

async function trimLogoToVisibleBounds(logo: Buffer): Promise<{
  buffer: Buffer
  bounds: VisibleLogoBounds
}> {
  const bounds = await getVisibleLogoBounds(logo)
  const sharp = await getSharp()
  if (
    bounds.left === 0 &&
    bounds.top === 0 &&
    bounds.width === bounds.sourceWidth &&
    bounds.height === bounds.sourceHeight
  ) {
    return { buffer: logo, bounds }
  }
  const buffer = await sharp(logo)
    .extract({
      left: bounds.left,
      top: bounds.top,
      width: bounds.width,
      height: bounds.height,
    })
    .png()
    .toBuffer()
  return { buffer, bounds }
}

async function sampleCornerLuminance(
  artwork: Buffer,
  corner: "bottom-left" | "bottom-right",
  boxW: number,
  boxH: number
): Promise<{ meanLuma: number; variance: number }> {
  const sharp = await getSharp()
  const left =
    corner === "bottom-left" ? LOGO_MARGIN_LEFT : GRAPHIC_WIDTH - LOGO_MARGIN_RIGHT - boxW
  const top = GRAPHIC_HEIGHT - LOGO_MARGIN_BOTTOM - boxH
  const clampedLeft = Math.max(0, Math.min(left, GRAPHIC_WIDTH - 1))
  const clampedTop = Math.max(0, Math.min(top, GRAPHIC_HEIGHT - 1))
  const w = Math.min(boxW, GRAPHIC_WIDTH - clampedLeft)
  const h = Math.min(boxH, GRAPHIC_HEIGHT - clampedTop)

  const { data, info } = await sharp(artwork)
    .extract({ left: clampedLeft, top: clampedTop, width: w, height: h })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })

  let sum = 0
  let sumSq = 0
  const n = info.width * info.height
  for (let i = 0; i < n; i++) {
    const r = data[i * 3]!
    const g = data[i * 3 + 1]!
    const b = data[i * 3 + 2]!
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
    sum += luma
    sumSq += luma * luma
  }
  const meanLuma = n > 0 ? sum / n : 128
  const variance = n > 0 ? Math.max(0, sumSq / n - meanLuma * meanLuma) : 0
  return { meanLuma, variance }
}

async function sampleLogoDominantLuma(logo: Buffer): Promise<number> {
  const sharp = await getSharp()
  const { data, info } = await sharp(logo)
    .ensureAlpha()
    .resize(48, 48, { fit: "inside" })
    .raw()
    .toBuffer({ resolveWithObject: true })
  let sum = 0
  let weight = 0
  for (let i = 0; i < info.width * info.height; i++) {
    const a = data[i * 4 + 3]!
    if (a < 32) continue
    const r = data[i * 4]!
    const g = data[i * 4 + 1]!
    const b = data[i * 4 + 2]!
    sum += 0.2126 * r + 0.7152 * g + 0.0722 * b
    weight += 1
  }
  return weight > 0 ? sum / weight : 40
}

/**
 * Pick the corner with better logo visibility: prefer quieter, more contrasting
 * backgrounds over busy/similar-luma regions.
 */
export async function chooseAutoLogoPlacement(
  artwork: Buffer,
  logoBoxW: number,
  logoBoxH: number,
  logoLuma: number
): Promise<"bottom-left" | "bottom-right"> {
  const left = await sampleCornerLuminance(artwork, "bottom-left", logoBoxW, logoBoxH)
  const right = await sampleCornerLuminance(artwork, "bottom-right", logoBoxW, logoBoxH)

  const score = (s: { meanLuma: number; variance: number }) => {
    const contrast = Math.abs(s.meanLuma - logoLuma)
    // Penalize busy backgrounds (high variance) and low contrast.
    return contrast * 1.4 - Math.sqrt(s.variance) * 0.35
  }

  return score(left) >= score(right) ? "bottom-left" : "bottom-right"
}

function needsContrastPlate(
  cornerLuma: number,
  logoLuma: number,
  variance: number
): boolean {
  const contrast = Math.abs(cornerLuma - logoLuma)
  // Dark/similar or busy backgrounds need a subtle plate.
  if (contrast < 55) return true
  if (variance > 1800 && contrast < 90) return true
  if (cornerLuma < 55 && logoLuma < 90) return true
  return false
}

async function buildContrastPlate(
  width: number,
  height: number,
  darkPlate: boolean
): Promise<Buffer> {
  const sharp = await getSharp()
  const padX = Math.round(width * 0.12)
  const padY = Math.round(height * 0.18)
  const plateW = width + padX * 2
  const plateH = height + padY * 2
  const radius = Math.max(8, Math.round(Math.min(plateW, plateH) * 0.12))
  const fill = darkPlate ? "rgba(8,16,32,0.42)" : "rgba(255,255,255,0.48)"
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${plateW}" height="${plateH}">
  <rect x="0" y="0" width="${plateW}" height="${plateH}" rx="${radius}" ry="${radius}" fill="${fill}"/>
</svg>`
  return sharp(Buffer.from(svg)).png().toBuffer()
}

export async function normalizeArtworkSize(artwork: Buffer): Promise<Buffer> {
  const sharp = await getSharp()
  const meta = await sharp(artwork).metadata()
  if (meta.width === GRAPHIC_WIDTH && meta.height === GRAPHIC_HEIGHT) {
    return artwork
  }
  return sharp(artwork)
    .resize(GRAPHIC_WIDTH, GRAPHIC_HEIGHT, { fit: "cover", position: "centre" })
    .png()
    .toBuffer()
}

export async function compositeAgencyLogo(
  artwork: Buffer,
  logo: Buffer,
  opts?: LogoCompositeOptions
): Promise<Buffer> {
  const sharp = await getSharp()
  const normalized = await normalizeArtworkSize(artwork)

  const useLegacy = opts?.useLegacyMaxBox === true || opts?.size === undefined
  // Campaign path always passes size; legacy callers omit size → keep prior max-box.
  const size: LogoCompositeSize = opts?.size ?? "medium"
  // Never default-on: size alone must not imply a square contrast plate.
  const contrastEnabled = opts?.contrastTreatment === true

  let resizedLogo: Buffer
  let logoW: number
  let logoH: number

  if (useLegacy && opts?.size === undefined) {
    resizedLogo = await sharp(logo)
      .resize({
        width: LOGO_MAX_WIDTH,
        height: LOGO_MAX_HEIGHT,
        fit: "inside",
        withoutEnlargement: true,
      })
      .png()
      .toBuffer()
    const logoMeta = await sharp(resizedLogo).metadata()
    logoW = logoMeta.width ?? LOGO_MAX_WIDTH
    logoH = logoMeta.height ?? LOGO_MAX_HEIGHT
  } else {
    const trimmed = await trimLogoToVisibleBounds(logo)
    const targetW = resolveLogoTargetWidth(GRAPHIC_WIDTH, size)
    resizedLogo = await sharp(trimmed.buffer)
      .resize({
        width: targetW,
        height: Math.round(GRAPHIC_HEIGHT * 0.22),
        fit: "inside",
        withoutEnlargement: false,
      })
      .png()
      .toBuffer()
    const logoMeta = await sharp(resizedLogo).metadata()
    logoW = logoMeta.width ?? targetW
    logoH = logoMeta.height ?? Math.round(targetW / 2)
  }

  const logoLuma = await sampleLogoDominantLuma(resizedLogo)

  let placement: "bottom-left" | "bottom-right"
  const requested = opts?.placement ?? "bottom-right"
  if (requested === "auto") {
    placement = await chooseAutoLogoPlacement(normalized, logoW, logoH, logoLuma)
  } else {
    placement = requested
  }

  const left =
    placement === "bottom-left"
      ? Math.max(LOGO_EDGE_PAD, LOGO_MARGIN_LEFT)
      : GRAPHIC_WIDTH - Math.max(LOGO_EDGE_PAD, LOGO_MARGIN_RIGHT) - logoW
  const top = GRAPHIC_HEIGHT - Math.max(LOGO_EDGE_PAD, LOGO_MARGIN_BOTTOM) - logoH

  let base = normalized
  if (opts?.scrubUnderlay) {
    base = await scrubLogoCorner(normalized, placement, logoW, logoH)
  }

  const composites: Array<{ input: Buffer; left: number; top: number }> = []

  // Opt-in plate path retained for rare experiments only — campaigns never enable it.
  if (contrastEnabled) {
    const cornerStats = await sampleCornerLuminance(normalized, placement, logoW, logoH)
    if (needsContrastPlate(cornerStats.meanLuma, logoLuma, cornerStats.variance)) {
      const darkPlate = cornerStats.meanLuma > 140
      const plate = await buildContrastPlate(logoW, logoH, darkPlate)
      const plateMeta = await sharp(plate).metadata()
      const plateW = plateMeta.width ?? logoW
      const plateH = plateMeta.height ?? logoH
      const plateLeft = Math.max(0, left - Math.round((plateW - logoW) / 2))
      const plateTop = Math.max(0, top - Math.round((plateH - logoH) / 2))
      composites.push({ input: plate, left: plateLeft, top: plateTop })
    }
  }

  composites.push({ input: resizedLogo, left, top })

  return sharp(base).composite(composites).png().toBuffer()
}

/** Hide anything painted in the logo corner before the official file is pasted. */
async function scrubLogoCorner(
  artwork: Buffer,
  placement: "bottom-left" | "bottom-right",
  logoW: number,
  logoH: number
): Promise<Buffer> {
  const sharp = await getSharp()
  const pad = 20
  const rawLeft =
    placement === "bottom-left"
      ? Math.max(LOGO_EDGE_PAD, LOGO_MARGIN_LEFT)
      : GRAPHIC_WIDTH - Math.max(LOGO_EDGE_PAD, LOGO_MARGIN_RIGHT) - logoW
  const rawTop = GRAPHIC_HEIGHT - Math.max(LOGO_EDGE_PAD, LOGO_MARGIN_BOTTOM) - logoH
  const left = Math.max(0, rawLeft - pad)
  const top = Math.max(0, rawTop - pad)
  const width = Math.min(GRAPHIC_WIDTH - left, logoW + pad * 2)
  const height = Math.min(GRAPHIC_HEIGHT - top, logoH + pad * 2)
  const sampleH = Math.max(16, Math.min(48, Math.round(height * 0.3)))
  const sampleTop = Math.max(0, top - sampleH)
  const sample = await sharp(artwork)
    .extract({ left, top: sampleTop, width, height: Math.min(sampleH, top + height) })
    .resize(width, height, { fit: "fill" })
    .blur(8)
    .png()
    .toBuffer()
  return sharp(artwork).composite([{ input: sample, left, top }]).png().toBuffer()
}

/** Resolved placement after auto (never "auto"). */
export type ResolvedLogoPlacement = "bottom-left" | "bottom-right"
