import { NextRequest, NextResponse } from "next/server"
import { checkAdminSession } from "@/lib/admin-auth"
import { parseDateRange } from "@/lib/pio-analytics"
import { isLookupIp, isLocalNetworkIp } from "@/lib/ip-location"
import { getVisitorDetail } from "@/lib/site-traffic-store"
import { parseCustomTrafficRange } from "@/lib/site-traffic"

export async function GET(request: NextRequest) {
  const isAdmin = await checkAdminSession()
  if (!isAdmin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { searchParams } = request.nextUrl
  const ip = searchParams.get("ip")?.trim() || ""
  if (!ip || ip.length > 80 || (!isLookupIp(ip) && !isLocalNetworkIp(ip) && ip !== "unknown")) {
    return NextResponse.json({ error: "That IP address is not valid" }, { status: 400 })
  }

  const rawStartMs = Number(searchParams.get("startMs"))
  const rawEndMs = Number(searchParams.get("endMs"))
  let startMs: number
  let endMs: number

  if (Number.isFinite(rawStartMs) && Number.isFinite(rawEndMs) && rawStartMs > 0 && rawEndMs >= rawStartMs) {
    startMs = rawStartMs
    endMs = rawEndMs
  } else if (searchParams.get("start") || searchParams.get("end")) {
    const custom = parseCustomTrafficRange(searchParams.get("start"), searchParams.get("end"), "day")
    startMs = custom.startMs
    endMs = custom.endMs
  } else {
    const preset = searchParams.get("preset") ?? "30d"
    const range = parseDateRange(preset)
    startMs = range.startMs
    endMs = range.endMs
  }

  const detail = await getVisitorDetail({ ip, startMs, endMs })
  return NextResponse.json(detail)
}
