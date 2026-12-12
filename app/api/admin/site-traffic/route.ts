import { NextRequest, NextResponse } from "next/server"
import { checkAdminSession } from "@/lib/admin-auth"
import { parseDateRange } from "@/lib/pio-analytics"
import { getSiteTrafficReport } from "@/lib/site-traffic-store"
import {
  defaultTrafficRange,
  parseCustomTrafficRange,
  type TrafficGrain,
} from "@/lib/site-traffic"

const GRAINS = new Set<TrafficGrain>(["hour", "day", "week", "month", "quarter", "year"])
const LEGACY_PRESETS = new Set(["7d", "30d", "90d", "year"])

export async function GET(request: NextRequest) {
  const isAdmin = await checkAdminSession()
  if (!isAdmin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { searchParams } = request.nextUrl
  const grainParam = searchParams.get("grain") || "day"
  const grain: TrafficGrain = GRAINS.has(grainParam as TrafficGrain) ? (grainParam as TrafficGrain) : "day"
  const preset = searchParams.get("preset")
  const customStart = searchParams.get("start")
  const customEnd = searchParams.get("end")

  let startMs: number
  let endMs: number
  let rangeLabel: string

  if (customStart || customEnd) {
    const parsed = parseCustomTrafficRange(customStart, customEnd, grain)
    startMs = parsed.startMs
    endMs = parsed.endMs
    rangeLabel = parsed.label
  } else if (preset && LEGACY_PRESETS.has(preset)) {
    const parsed = parseDateRange(preset)
    startMs = parsed.startMs
    endMs = parsed.endMs
    rangeLabel =
      preset === "7d"
        ? "Last 7 days"
        : preset === "30d"
          ? "Last 30 days"
          : preset === "90d"
            ? "Last 90 days"
            : "This year"
  } else {
    const parsed = defaultTrafficRange(grain)
    startMs = parsed.startMs
    endMs = parsed.endMs
    rangeLabel = parsed.label
  }

  const report = await getSiteTrafficReport({ startMs, endMs, grain })
  return NextResponse.json({ grain, startMs, endMs, rangeLabel, ...report })
}
