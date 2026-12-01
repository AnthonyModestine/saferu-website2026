import { NextResponse } from "next/server"
import { continueAutomation, cronAuthorized } from "@/lib/weekly-campaigns/kick"
import { runCampaignAutomationStep } from "@/lib/weekly-campaigns/run-job"

export const maxDuration = 300

async function handle(request: Request) {
  if (!process.env.CRON_SECRET?.trim()) {
    return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 503 })
  }
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const result = await runCampaignAutomationStep({ manual: false })
  if (result.continue) continueAutomation(request)
  return NextResponse.json({
    ok: result.ok,
    action: result.action,
    continue: result.continue,
    message: result.message,
    phase: result.state?.phase || null,
    weekKey: result.state?.weekKey || null,
  })
}

export async function GET(request: Request) {
  return handle(request)
}

export async function POST(request: Request) {
  return handle(request)
}
