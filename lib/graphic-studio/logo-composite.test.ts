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
  compositeAgencyLogo,
  LOGO_MARGIN_LEFT,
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

describe("compositeAgencyLogo placement", () => {
  it("defaults to bottom-right (customer behavior)", async () => {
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
    const composed = await compositeAgencyLogo(artwork, logo, { placement: "bottom-left" })
    const sharp = await getSharp()

    const resizedH = Math.min(LOGO_MAX_HEIGHT, 80)
    const resizedW = Math.min(LOGO_MAX_WIDTH, 200)
    const left = LOGO_MARGIN_LEFT
    const top = GRAPHIC_HEIGHT - LOGO_MARGIN_BOTTOM - resizedH

    const leftSample = await sharp(composed)
      .extract({
        left: left + Math.floor(resizedW / 2),
        top: top + Math.floor(resizedH / 2),
        width: 1,
        height: 1,
      })
      .raw()
      .toBuffer()
    assert.ok(leftSample[1]! > 200, "bottom-left should include green logo pixels")

    // Opposite corner should still be artwork blue-ish, not green
    const rightSample = await sharp(composed)
      .extract({
        left: GRAPHIC_WIDTH - LOGO_MARGIN_RIGHT - Math.floor(resizedW / 2),
        top: top + Math.floor(resizedH / 2),
        width: 1,
        height: 1,
      })
      .raw()
      .toBuffer()
    assert.ok(rightSample[1]! < 100, "bottom-right should remain artwork without green logo")
  })
})
