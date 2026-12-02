import { NextResponse } from "next/server"
import { checkAdminSession } from "@/lib/admin-auth"
import { processDueOutreach } from "@/lib/outreach-schedule"

export const maxDuration = 300

export async function POST() {
  const ok = await checkAdminSession()
  if (!ok) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const result = await processDueOutreach()
  return NextResponse.json({ ok: true, ...result })
}
