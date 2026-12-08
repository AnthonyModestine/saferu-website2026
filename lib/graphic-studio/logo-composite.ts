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
  /**
   * Preset (`small`/`medium`/`large`) or continuous scale:
   * - fraction 0.08–0.24
   * - percent 8–24
   */
  size?: LogoCompositeSize | number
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
   * Cover model-drawn fake logos under the *opaque* pixels of the official
   * file before paste. Never paints a rectangular blur plate — scrub is
   * always masked to the logo alpha. Transparent logos keep true scene
   * pixels in clear areas.
   */
  scrubUnderlay?: boolean
  /**
   * When true (default), try to knock out a uniform white/solid backdrop
   * on otherwise-opaque logo uploads so only the mark remains.
   */
  knockOutSolidBackdrop?: boolean
}

export function resolveLogoTargetWidth(
  graphicWidth: number,
  size: LogoCompositeSize | number = "medium"
): number {
  let fraction: number
  if (typeof size === "number" && Number.isFinite(size)) {
    fraction = size > 1 ? size / 100 : size
    fraction = Math.min(0.24, Math.max(0.08, fraction))
  } else if (size === "small" || size === "medium" || size === "large") {
    fraction = LOGO_VISIBLE_WIDTH_FRACTIONS[size]
  } else {
    fraction = LOGO_VISIBLE_WIDTH_FRACTIONS.medium
  }
  return Math.round(graphicWidth * fraction)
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

/** Fraction of pixels with alpha below threshold — true PNG transparency. */
export async function measureLogoTransparencyRatio(
  logo: Buffer,
  alphaThreshold = 16
): Promise<number> {
  const sharp = await getSharp()
  const { data, info } = await sharp(logo)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const n = info.width * info.height
  if (n <= 0) return 0
  let clear = 0
  for (let i = 0; i < n; i++) {
    if (data[i * 4 + 3]! <= alphaThreshold) clear += 1
  }
  return clear / n
}

function colorDistance(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const dr = r1 - r2
  const dg = g1 - g2
  const db = b1 - b2
  return Math.sqrt(dr * dr + dg * dg + db * db)
}

/**
 * Knock out a uniform solid backdrop (white or colored) that touches the
 * edges of an otherwise-opaque logo upload. Logos that already have real
 * transparency are left untouched. Edge-connected flood only — interior
 * whites that are part of the mark are preserved when not edge-connected.
 */
export async function knockOutSolidLogoBackdrop(logo: Buffer): Promise<{
  buffer: Buffer
  knockedOut: boolean
}> {
  const transparency = await measureLogoTransparencyRatio(logo)
  // Already a real transparent asset — do not alter.
  if (transparency >= 0.08) {
    return { buffer: logo, knockedOut: false }
  }

  const sharp = await getSharp()
  const { data, info } = await sharp(logo)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const width = info.width
  const height = info.height
  const n = width * height
  if (n < 16) return { buffer: logo, knockedOut: false }

  // Sample edge pixels for a dominant backdrop color.
  const edgeIdx: number[] = []
  for (let x = 0; x < width; x++) {
    edgeIdx.push(x)
    edgeIdx.push((height - 1) * width + x)
  }
  for (let y = 1; y < height - 1; y++) {
    edgeIdx.push(y * width)
    edgeIdx.push(y * width + (width - 1))
  }

  let sumR = 0
  let sumG = 0
  let sumB = 0
  for (const idx of edgeIdx) {
    sumR += data[idx * 4]!
    sumG += data[idx * 4 + 1]!
    sumB += data[idx * 4 + 2]!
  }
  const er = sumR / edgeIdx.length
  const eg = sumG / edgeIdx.length
  const eb = sumB / edgeIdx.length

  let varSum = 0
  for (const idx of edgeIdx) {
    const d = colorDistance(data[idx * 4]!, data[idx * 4 + 1]!, data[idx * 4 + 2]!, er, eg, eb)
    varSum += d * d
  }
  const edgeStd = Math.sqrt(varSum / edgeIdx.length)
  // Edges are multicolored / photographic — unsafe to knock out.
  if (edgeStd > 28) return { buffer: logo, knockedOut: false }

  const matchThreshold = Math.max(28, edgeStd * 2.2 + 12)
  const isBackdrop = (idx: number) => {
    const a = data[idx * 4 + 3]!
    if (a < 8) return true
    return (
      colorDistance(data[idx * 4]!, data[idx * 4 + 1]!, data[idx * 4 + 2]!, er, eg, eb) <=
      matchThreshold
    )
  }

  // Edge-connected flood fill into matching backdrop pixels.
  const kill = new Uint8Array(n)
  const queue = new Int32Array(n)
  let qh = 0
  let qt = 0
  const push = (idx: number) => {
    if (kill[idx]) return
    if (!isBackdrop(idx)) return
    kill[idx] = 1
    queue[qt++] = idx
  }
  for (const idx of edgeIdx) push(idx)

  while (qh < qt) {
    const idx = queue[qh++]!
    const x = idx % width
    const y = (idx / width) | 0
    if (x > 0) push(idx - 1)
    if (x + 1 < width) push(idx + 1)
    if (y > 0) push(idx - width)
    if (y + 1 < height) push(idx + width)
  }

  let killed = 0
  for (let i = 0; i < n; i++) {
    if (!kill[i]) continue
    data[i * 4 + 3] = 0
    killed += 1
  }

  // Require a meaningful backdrop removal and a remaining opaque mark.
  const killedRatio = killed / n
  if (killedRatio < 0.12 || killedRatio > 0.97) {
    return { buffer: logo, knockedOut: false }
  }

  const buffer = await sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), {
    raw: { width, height, channels: 4 },
  })
    .png()
    .toBuffer()
  return { buffer, knockedOut: true }
}

type CornerStats = {
  meanLuma: number
  variance: number
  /** Mean local luma gradient — high when the corner has text or fine detail. */
  edgeDensity: number
}

async function sampleCornerLuminance(
  artwork: Buffer,
  corner: "bottom-left" | "bottom-right",
  boxW: number,
  boxH: number
): Promise<CornerStats> {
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

  const width = info.width
  const height = info.height
  const lumaAt = (x: number, y: number) => {
    const i = (y * width + x) * 3
    return 0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!
  }

  let sum = 0
  let sumSq = 0
  let edgeSum = 0
  let edgeN = 0
  const n = width * height
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const luma = lumaAt(x, y)
      sum += luma
      sumSq += luma * luma
      if (x + 1 < width && y + 1 < height) {
        edgeSum += Math.abs(luma - lumaAt(x + 1, y)) + Math.abs(luma - lumaAt(x, y + 1))
        edgeN += 1
      }
    }
  }
  const meanLuma = n > 0 ? sum / n : 128
  const variance = n > 0 ? Math.max(0, sumSq / n - meanLuma * meanLuma) : 0
  const edgeDensity = edgeN > 0 ? edgeSum / edgeN : 0
  return { meanLuma, variance, edgeDensity }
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
 * Pick the corner that will not cover words / important detail:
 * prefer quieter, lower edge-density corners with decent logo contrast.
 * High edge density is a strong proxy for on-graphic text.
 */
export async function chooseAutoLogoPlacement(
  artwork: Buffer,
  logoBoxW: number,
  logoBoxH: number,
  logoLuma: number
): Promise<"bottom-left" | "bottom-right"> {
  const left = await sampleCornerLuminance(artwork, "bottom-left", logoBoxW, logoBoxH)
  const right = await sampleCornerLuminance(artwork, "bottom-right", logoBoxW, logoBoxH)

  // Hard prefer the quieter corner when one side looks like text / fine lettering.
  const denserIsRight = right.edgeDensity > left.edgeDensity * 1.35
  const denserIsLeft = left.edgeDensity > right.edgeDensity * 1.35
  if (denserIsRight && right.edgeDensity > 10) return "bottom-left"
  if (denserIsLeft && left.edgeDensity > 10) return "bottom-right"

  const score = (s: CornerStats) => {
    const contrast = Math.abs(s.meanLuma - logoLuma)
    // Edge density still matters for near ties: covering letters is worst.
    return contrast * 1.2 - Math.sqrt(s.variance) * 0.25 - s.edgeDensity * 6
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
  const size: LogoCompositeSize | number = opts?.size ?? "medium"
  // Never default-on: size alone must not imply a square contrast plate.
  const contrastEnabled = opts?.contrastTreatment === true
  const allowKnockOut = opts?.knockOutSolidBackdrop !== false

  let preparedLogo = logo
  if (allowKnockOut) {
    const knocked = await knockOutSolidLogoBackdrop(logo)
    preparedLogo = knocked.buffer
  }

  let resizedLogo: Buffer
  let logoW: number
  let logoH: number

  if (useLegacy && opts?.size === undefined) {
    // Legacy max-box still trims transparent padding so clear PNGs don't
    // reserve empty space around the mark.
    const trimmed = await trimLogoToVisibleBounds(preparedLogo)
    resizedLogo = await sharp(trimmed.buffer)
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
    const trimmed = await trimLogoToVisibleBounds(preparedLogo)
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
    // Masked to logo alpha — never a visible rectangular blur plate.
    base = await scrubLogoCornerMasked(normalized, left, top, logoW, logoH, resizedLogo)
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

/**
 * Softly cover model-drawn content under opaque logo pixels only.
 * Transparent regions keep the original artwork — no blurry bounding box.
 */
async function scrubLogoCornerMasked(
  artwork: Buffer,
  left: number,
  top: number,
  logoW: number,
  logoH: number,
  logoPng: Buffer
): Promise<Buffer> {
  const sharp = await getSharp()
  const width = Math.min(logoW, GRAPHIC_WIDTH - left)
  const height = Math.min(logoH, GRAPHIC_HEIGHT - top)
  if (width < 4 || height < 4) return artwork

  const sampleH = Math.max(12, Math.min(40, Math.round(height * 0.28)))
  const sampleTop = Math.max(0, top - sampleH)
  const sampleHeight = Math.min(sampleH, Math.max(1, top))

  // Sample a strip above the logo and stretch — then mask to logo alpha.
  const scrubRgb = await sharp(artwork)
    .extract({
      left,
      top: sampleTop,
      width,
      height: sampleHeight > 0 ? sampleHeight : Math.min(height, GRAPHIC_HEIGHT - top),
    })
    .resize(width, height, { fit: "fill" })
    .blur(4)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })

  const logoRaw = await sharp(logoPng)
    .ensureAlpha()
    .resize(width, height, { fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true })

  const out = Buffer.from(scrubRgb.data)
  for (let i = 0; i < width * height; i++) {
    // Exact logo alpha — no dilation pad. Transparent pixels keep the scene;
    // opaque mark pixels hide this under-scrub after the logo is pasted.
    out[i * 4 + 3] = logoRaw.data[i * 4 + 3]!
  }

  const masked = await sharp(out, {
    raw: { width, height, channels: 4 },
  })
    .png()
    .toBuffer()

  return sharp(artwork).composite([{ input: masked, left, top }]).png().toBuffer()
}

/** Resolved placement after auto (never "auto"). */
export type ResolvedLogoPlacement = "bottom-left" | "bottom-right"
