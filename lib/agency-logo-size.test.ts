import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  AGENCY_LOGO_SCALE_DEFAULT,
  agencyLogoScaleToFraction,
  agencyLogoScaleToPreset,
  normalizeAgencyLogoScale,
} from "@/lib/agency-logo-size"

describe("agency logo scale", () => {
  it("clamps continuous percent values", () => {
    assert.equal(normalizeAgencyLogoScale(undefined), AGENCY_LOGO_SCALE_DEFAULT)
    assert.equal(normalizeAgencyLogoScale(3), 8)
    assert.equal(normalizeAgencyLogoScale(40), 24)
    assert.equal(normalizeAgencyLogoScale(18), 18)
  })

  it("maps legacy presets and fractions", () => {
    assert.equal(normalizeAgencyLogoScale("small"), 11)
    assert.equal(normalizeAgencyLogoScale("medium"), 16)
    assert.equal(normalizeAgencyLogoScale("large"), 20)
    assert.equal(normalizeAgencyLogoScale(0.12), 12)
    assert.equal(agencyLogoScaleToFraction(16), 0.16)
    assert.equal(agencyLogoScaleToPreset(11), "small")
    assert.equal(agencyLogoScaleToPreset(16), "medium")
    assert.equal(agencyLogoScaleToPreset(20), "large")
  })
})
