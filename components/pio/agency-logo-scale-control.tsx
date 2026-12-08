"use client"

import Image from "next/image"
import { Label } from "@/components/ui/label"
import { Slider } from "@/components/ui/slider"
import {
  AGENCY_LOGO_SCALE_DEFAULT,
  AGENCY_LOGO_SCALE_MAX,
  AGENCY_LOGO_SCALE_MIN,
  normalizeAgencyLogoScale,
} from "@/lib/agency-logo-size"

export function AgencyLogoScaleControl({
  logoUrl,
  value,
  disabled,
  onChange,
  onChangeCommitted,
  id = "logo-scale",
}: {
  logoUrl?: string | null
  value: number
  disabled?: boolean
  onChange: (scale: number) => void
  /** Optional persist when the user finishes dragging. */
  onChangeCommitted?: (scale: number) => void
  id?: string
}) {
  const scale = normalizeAgencyLogoScale(value ?? AGENCY_LOGO_SCALE_DEFAULT)

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={id}>Resize logo on graphics</Label>
        <span className="text-xs font-medium text-muted-foreground tabular-nums">
          {scale}% wide
        </span>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#e2e8f5] bg-[#0d1526]">
        <div className="relative aspect-video w-full">
          <div className="absolute inset-0 bg-gradient-to-br from-[#132038] via-[#1a2744] to-[#0d1526]" />
          <div className="absolute left-3 top-3 max-w-[55%] space-y-1">
            <div className="h-2.5 w-28 rounded bg-white/80" />
            <div className="h-1.5 w-40 rounded bg-white/35" />
            <div className="h-1.5 w-36 rounded bg-white/25" />
          </div>
          <div
            className="absolute bottom-2 right-2 flex items-end justify-end"
            style={{ width: `${scale}%` }}
          >
            <div className="relative aspect-square w-full overflow-hidden rounded-sm bg-white/5">
              {logoUrl ? (
                <Image
                  src={logoUrl}
                  alt="Logo size preview"
                  fill
                  className="object-contain"
                  unoptimized
                />
              ) : (
                <div className="flex h-full items-center justify-center text-[10px] text-white/50">
                  Logo
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <Slider
        id={id}
        min={AGENCY_LOGO_SCALE_MIN}
        max={AGENCY_LOGO_SCALE_MAX}
        step={1}
        value={[scale]}
        disabled={disabled}
        onValueChange={(next) => {
          const n = normalizeAgencyLogoScale(next[0])
          onChange(n)
        }}
        onValueCommit={(next) => {
          const n = normalizeAgencyLogoScale(next[0])
          onChangeCommitted?.(n)
        }}
        aria-label="Logo size on graphics"
      />
      <div className="flex justify-between text-[11px] text-muted-foreground">
        <span>Smaller</span>
        <span>Drag to resize</span>
        <span>Larger</span>
      </div>
      <p className="text-xs text-muted-foreground">
        SaferU still keeps the logo in a clear corner. Generate a new graphic to apply a new size.
      </p>
    </div>
  )
}
