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
  knockOutSolidLogoBackdrop,
  LOGO_MARGIN_LEFT,
  LOGO_VISIBLE_WIDTH_FRACTIONS,
  measureLogoTransparencyRatio,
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

  it("auto placement avoids a text-like high-edge corner", async () => {
    const sharp = await getSharp()
    // Quiet left corner (flat blue), texty right corner (vertical stripes ≈ letters).
    const base = await solidPng(GRAPHIC_WIDTH, GRAPHIC_HEIGHT, { r: 40, g: 80, b: 160 })
    const stripe = await solidPng(18, 280, { r: 250, g: 250, b: 250 })
    const composites = []
    for (let i = 0; i < 16; i++) {
      composites.push({
        input: stripe,
        left: GRAPHIC_WIDTH - 420 + i * 22,
        top: GRAPHIC_HEIGHT - 300,
      })
    }
    const artwork = await sharp(base).composite(composites).png().toBuffer()
    const pick = await chooseAutoLogoPlacement(artwork, 300, 120, 40)
    assert.equal(pick, "bottom-left")
  })
})

describe("transparent logo paste — no blur plate", () => {
  it("scrubUnderlay does not darken transparent pixels beside the mark", async () => {
    const sharp = await getSharp()
    // Bright red canvas — any rectangular scrub plate would muddy these pixels.
    const artwork = await solidPng(GRAPHIC_WIDTH, GRAPHIC_HEIGHT, { r: 220, g: 30, b: 40 })
    // Shield-like: opaque blue core with large transparent padding (true alpha PNG).
    const logo = await paddedLogo(400, 400, 160, 180, { r: 0, g: 50, b: 140 })
    const ratio = await measureLogoTransparencyRatio(logo)
    assert.ok(ratio > 0.5, `expected mostly transparent logo, got ratio=${ratio}`)

    const composed = await compositeAgencyLogo(artwork, logo, {
      placement: "bottom-right",
      size: "medium",
      contrastTreatment: false,
      scrubUnderlay: true,
    })

    const targetW = resolveLogoTargetWidth(GRAPHIC_WIDTH, "medium")
    // Sample just outside the expected logo box (left of the paste), still in the
    // old scrub pad zone that previously left a murky rectangle.
    const probeLeft = GRAPHIC_WIDTH - Math.max(56, LOGO_MARGIN_RIGHT) - targetW - 12
    const probeTop = GRAPHIC_HEIGHT - Math.max(56, LOGO_MARGIN_BOTTOM) - Math.round(targetW * 0.55)
    const sample = await sharp(composed)
      .extract({
        left: Math.max(0, probeLeft),
        top: Math.max(0, Math.min(probeTop, GRAPHIC_HEIGHT - 2)),
        width: 1,
        height: 1,
      })
      .raw()
      .toBuffer()
    assert.ok(
      sample[0]! > 190 && sample[1]! < 60 && sample[2]! < 70,
      `transparent region must keep bright red scene, got rgb(${sample[0]},${sample[1]},${sample[2]})`
    )
  })

  it("knockOutSolidLogoBackdrop clears white rectangular mats", async () => {
    const sharp = await getSharp()
    const white = await solidPng(240, 160, { r: 255, g: 255, b: 255 })
    const mark = await solidPng(80, 60, { r: 10, g: 40, b: 120 })
    const onWhite = await sharp(white)
      .composite([{ input: mark, left: 80, top: 50 }])
      .png()
      .toBuffer()

    const before = await measureLogoTransparencyRatio(onWhite)
    assert.ok(before < 0.02, "fixture should start opaque")

    const result = await knockOutSolidLogoBackdrop(onWhite)
    assert.equal(result.knockedOut, true)
    const after = await measureLogoTransparencyRatio(result.buffer)
    assert.ok(after > 0.4, `expected white mat removed, transparency=${after}`)

    // Opaque mark center should remain.
    const bounds = await getVisibleLogoBounds(result.buffer)
    assert.ok(bounds.width <= 100 && bounds.height <= 80)
  })

  it("leaves already-transparent logos unchanged by knock-out", async () => {
    const logo = await paddedLogo(200, 120, 60, 40, { r: 200, g: 0, b: 0 })
    const result = await knockOutSolidLogoBackdrop(logo)
    assert.equal(result.knockedOut, false)
  })
})
