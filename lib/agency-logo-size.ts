/**
 * Continuous agency logo scale for Graphic Studio paste.
 * Stored as percent of graphic width (e.g. 16 = ~16% of the canvas).
 */

export const AGENCY_LOGO_SCALE_MIN = 8
export const AGENCY_LOGO_SCALE_MAX = 24
export const AGENCY_LOGO_SCALE_DEFAULT = 16

/** @deprecated Prefer logoScale percent. Kept for older saved settings. */
export type AgencyLogoSize = "small" | "medium" | "large"

const PRESET_TO_SCALE: Record<AgencyLogoSize, number> = {
  small: 11,
  medium: 16,
  large: 20,
}

export const AGENCY_LOGO_SIZE_OPTIONS: Array<{
  value: AgencyLogoSize
  label: string
  hint: string
}> = [
  { value: "small", label: "Small", hint: "Subtle (~11%)" },
  { value: "medium", label: "Medium", hint: "Default (~16%)" },
  { value: "large", label: "Large", hint: "Prominent (~20%)" },
]

/** Clamp / coerce any saved value into an 8–24% width scale. */
export function normalizeAgencyLogoScale(value: unknown): number {
  if (typeof value === "string") {
    const preset = PRESET_TO_SCALE[value as AgencyLogoSize]
    if (preset) return preset
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return normalizeAgencyLogoScale(parsed)
    return AGENCY_LOGO_SCALE_DEFAULT
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    // Accept either percent (8–24) or fraction (0.08–0.24).
    const percent = value > 0 && value <= 1 ? value * 100 : value
    return Math.round(
      Math.min(AGENCY_LOGO_SCALE_MAX, Math.max(AGENCY_LOGO_SCALE_MIN, percent))
    )
  }
  return AGENCY_LOGO_SCALE_DEFAULT
}

/** Fraction of graphic width used when pasting the logo. */
export function agencyLogoScaleToFraction(scale: unknown): number {
  return normalizeAgencyLogoScale(scale) / 100
}

/** Map continuous scale back to nearest legacy preset (APIs that still expect one). */
export function agencyLogoScaleToPreset(scale: unknown): AgencyLogoSize {
  const n = normalizeAgencyLogoScale(scale)
  if (n <= 12) return "small"
  if (n >= 18) return "large"
  return "medium"
}

/** @deprecated Use normalizeAgencyLogoScale. */
export function normalizeAgencyLogoSize(value: unknown): AgencyLogoSize {
  return agencyLogoScaleToPreset(value)
}
