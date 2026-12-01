import { NextRequest, NextResponse } from "next/server"
import { checkAdminSession } from "@/lib/admin-auth"
import { parseDateRange } from "@/lib/pio-analytics"
import { getSiteTrafficReport } from "@/lib/site-traffic-store"
import type { TrafficGrain } from "@/lib/site-traffic"

const GRAINS = new Set<TrafficGrain>(["hour", "day", "week", "month", "quarter", "year"])

export async function GET(request: NextRequest) {
  const isAdmin = await checkAdminSession()
  if (!isAdmin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { searchParams } = request.nextUrl
  const preset = searchParams.get("preset") ?? "30d"
  const grainParam = searchParams.get("grain") || "day"
  const grain: TrafficGrain = GRAINS.has(grainParam as TrafficGrain) ? (grainParam as TrafficGrain) : "day"
  const range = parseDateRange(preset, searchParams.get("start") ?? undefined, searchParams.get("end") ?? undefined)
  const report = await getSiteTrafficReport({ startMs: range.startMs, endMs: range.endMs, grain })
  return NextResponse.json({ grain, ...report })
}
