import { NextRequest, NextResponse } from "next/server"
import { checkAdminSession } from "@/lib/admin-auth"
import { parseDateRange } from "@/lib/pio-analytics"
import { isLookupIp, isLocalNetworkIp } from "@/lib/ip-location"
import { getVisitorDetail } from "@/lib/site-traffic-store"

export async function GET(request: NextRequest) {
  const isAdmin = await checkAdminSession()
  if (!isAdmin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { searchParams } = request.nextUrl
  const ip = searchParams.get("ip")?.trim() || ""
  if (!ip || ip.length > 80 || (!isLookupIp(ip) && !isLocalNetworkIp(ip) && ip !== "unknown")) {
    return NextResponse.json({ error: "That IP address is not valid" }, { status: 400 })
  }
  const preset = searchParams.get("preset") ?? "30d"
  const range = parseDateRange(preset, searchParams.get("start") ?? undefined, searchParams.get("end") ?? undefined)
  const detail = await getVisitorDetail({ ip, startMs: range.startMs, endMs: range.endMs })
  return NextResponse.json(detail)
}
