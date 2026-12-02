import { NextResponse } from "next/server"
import { cronAuthorized } from "@/lib/weekly-campaigns/kick"
import { processDueOutreach } from "@/lib/outreach-schedule"

export const maxDuration = 300

export async function GET(request: Request) {
  if (!process.env.CRON_SECRET?.trim()) {
    return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 503 })
  }
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const result = await processDueOutreach()
  return NextResponse.json({ ok: true, ...result })
}
