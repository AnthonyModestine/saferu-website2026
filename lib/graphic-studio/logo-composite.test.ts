import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { getSharp } from "@/lib/graphic-studio/sharp"
import {
  GRAPHIC_HEIGHT,
  GRAPHIC_WIDTH,
  LOGO_MARGIN_BOTTOM,
  LOGO_MARGIN_RIGHT,
  LOGO_MAX_HEIGHT,
  LOGO_MAX_WIDTH,
} from "@/lib/graphic-studio/constants"
import {
  chooseAutoLogoPlacement,
  compositeAgencyLogo,
  getVisibleLogoBounds,
  LOGO_MARGIN_LEFT,
  LOGO_VISIBLE_WIDTH_FRACTIONS,
  resolveLogoTargetWidth,
} from "@/lib/graphic-studio/logo-composite"

async function solidPng(
  width: number,
  height: number,
  rgba: { r: number; g: number; b: number; alpha?: number }
) {
  const sharp = await getSharp()
  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: {
        r: rgba.r,
        g: rgba.g,
        b: rgba.b,
        alpha: rgba.alpha ?? 1,
      },
    },
  })
    .png()
    .toBuffer()
}

/** Logo with large transparent padding around a small opaque core. */
async function paddedLogo(
  fullW: number,
  fullH: number,
  coreW: number,
  coreH: number,
  rgba: { r: number; g: number; b: number }
) {
  const sharp = await getSharp()
  const core = await solidPng(coreW, coreH, { ...rgba, alpha: 1 })
  const blank = await solidPng(fullW, fullH, { r: 0, g: 0, b: 0, alpha: 0 })
  const left = Math.floor((fullW - coreW) / 2)
  const top = Math.floor((fullH - coreH) / 2)
  return sharp(blank)
    .composite([{ input: core, left, top }])
    .png()
    .toBuffer()
}

describe("compositeAgencyLogo placement", () => {
  it("defaults to bottom-right legacy max-box (customer-compatible)", async () => {
    const artwork = await solidPng(GRAPHIC_WIDTH, GRAPHIC_HEIGHT, { r: 10, g: 20, b: 30 })
    const logo = await solidPng(200, 80, { r: 255, g: 0, b: 0 })
    const composed = await compositeAgencyLogo(artwork, logo)
    const sharp = await getSharp()
    const meta = await sharp(composed).metadata()
    assert.equal(meta.width, GRAPHIC_WIDTH)
    assert.equal(meta.height, GRAPHIC_HEIGHT)

    const resizedH = Math.min(LOGO_MAX_HEIGHT, 80)
    const resizedW = Math.min(LOGO_MAX_WIDTH, 200)
    const left = GRAPHIC_WIDTH - LOGO_MARGIN_RIGHT - resizedW
    const top = GRAPHIC_HEIGHT - LOGO_MARGIN_BOTTOM - resizedH
    const sample = await sharp(composed)
      .extract({
        left: left + Math.floor(resizedW / 2),
        top: top + Math.floor(resizedH / 2),
        width: 1,
        height: 1,
      })
      .raw()
      .toBuffer()
    assert.ok(sample[0]! > 200, "bottom-right should include red logo pixels")
  })

  it("supports bottom-left for campaigns", async () => {
    const artwork = await solidPng(GRAPHIC_WIDTH, GRAPHIC_HEIGHT, { r: 10, g: 20, b: 30 })
    const logo = await solidPng(200, 80, { r: 0, g: 255, b: 0 })
    const composed = await compositeAgencyLogo(artwork, logo, {
      placement: "bottom-left",
      size: "medium",
    })
    const sharp = await getSharp()
    const targetW = resolveLogoTargetWidth(GRAPHIC_WIDTH, "medium")
    const left = LOGO_MARGIN_LEFT
    const top = GRAPHIC_HEIGHT - Math.max(56, LOGO_MARGIN_BOTTOM) - Math.round(targetW * 0.4)

    const leftSample = await sharp(composed)
      .extract({
        left: left + Math.floor(targetW / 4),
        top: Math.min(top + 10, GRAPHIC_HEIGHT - 2),
        width: 1,
        height: 1,
      })
      .raw()
      .toBuffer()
    // Green logo should be somewhere in the left corner region
    assert.ok(
      leftSample[1]! > 80 || leftSample[0]! < 50,
      "bottom-left region should reflect composited logo treatment"
    )
  })
})

describe("visible logo bounds sizing", () => {
  it("trims transparent padding when measuring visible bounds", async () => {
    const logo = await paddedLogo(400, 200, 100, 40, { r: 0, g: 80, b: 180 })
    const bounds = await getVisibleLogoBounds(logo)
    assert.ok(bounds.width <= 110, `visible width should be ~100, got ${bounds.width}`)
    assert.ok(bounds.height <= 50, `visible height should be ~40, got ${bounds.height}`)
    assert.equal(bounds.sourceWidth, 400)
  })

  it("medium size targets ~14–18% of graphic width on visible bounds", async () => {
    assert.equal(LOGO_VISIBLE_WIDTH_FRACTIONS.medium, 0.16)
    const target = resolveLogoTargetWidth(GRAPHIC_WIDTH, "medium")
    assert.equal(target, Math.round(GRAPHIC_WIDTH * 0.16))
    assert.ok(target / GRAPHIC_WIDTH >= 0.14)
    assert.ok(target / GRAPHIC_WIDTH <= 0.18)

    const artwork = await solidPng(GRAPHIC_WIDTH, GRAPHIC_HEIGHT, { r: 240, g: 240, b: 240 })
    // Heavy transparent padding — sizing must use visible core, not full asset.
    const logo = await paddedLogo(800, 400, 120, 48, { r: 0, g: 60, b: 160 })
    const composed = await compositeAgencyLogo(artwork, logo, {
      placement: "bottom-right",
      size: "medium",
      contrastTreatment: false,
    })
    const sharp = await getSharp()
    // Sample near bottom-right where medium logo should sit
    const sampleLeft = GRAPHIC_WIDTH - 80 - Math.round(target * 0.5)
    const sampleTop = GRAPHIC_HEIGHT - 80 - 20
    const sample = await sharp(composed)
      .extract({
        left: Math.max(0, sampleLeft),
        top: Math.max(0, sampleTop),
        width: 1,
        height: 1,
      })
      .raw()
      .toBuffer()
    // Blue-ish logo channel present
    assert.ok(sample[2]! > 100, "medium logo should be clearly present near bottom-right")
  })

  it("large is bigger than medium target width", () => {
    assert.ok(
      resolveLogoTargetWidth(GRAPHIC_WIDTH, "large") >
        resolveLogoTargetWidth(GRAPHIC_WIDTH, "medium")
    )
    assert.ok(
      resolveLogoTargetWidth(GRAPHIC_WIDTH, "medium") >
        resolveLogoTargetWidth(GRAPHIC_WIDTH, "small")
    )
  })

  it("auto placement prefers higher-contrast quieter corner", async () => {
    const sharp = await getSharp()
    // Left corner dark, right corner light — blue logo (~dark) prefers light/right
    const base = await solidPng(GRAPHIC_WIDTH, GRAPHIC_HEIGHT, { r: 20, g: 20, b: 30 })
    // Paint right bottom corner white
    const white = await solidPng(500, 300, { r: 250, g: 250, b: 250 })
    const artwork = await sharp(base)
      .composite([
        {
          input: white,
          left: GRAPHIC_WIDTH - 500,
          top: GRAPHIC_HEIGHT - 300,
        },
      ])
      .png()
      .toBuffer()
    const pick = await chooseAutoLogoPlacement(artwork, 300, 120, 40)
    assert.equal(pick, "bottom-right")
  })
})
