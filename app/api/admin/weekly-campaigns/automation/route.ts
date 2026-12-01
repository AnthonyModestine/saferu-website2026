import { NextResponse } from "next/server"
import { unauthorizedIfNotAdmin } from "@/lib/require-admin-api"
import { loadAutomation } from "@/lib/weekly-campaigns/automation-store"
import {
  campaignBudgetUsd,
  campaignImageCap,
  campaignImageModel,
  campaignVisionModels,
  campaignWriterModels,
} from "@/lib/weekly-campaigns/campaign-models"
import { continueAutomation } from "@/lib/weekly-campaigns/kick"
import {
  enqueueBatchGraphics,
  runCampaignAutomationStep,
  setAutomationEnabled,
} from "@/lib/weekly-campaigns/run-job"
import { nextMondayNineLabel } from "@/lib/weekly-campaigns/schedule"

export const maxDuration = 300

export async function GET() {
  const denied = await unauthorizedIfNotAdmin()
  if (denied) return denied
  const state = await loadAutomation()
  return NextResponse.json({
    state,
    nextRun: nextMondayNineLabel(),
    models: {
      writer: campaignWriterModels()[0],
      writerFallback: campaignWriterModels()[1] || null,
      image: campaignImageModel(),
      vision: campaignVisionModels()[0],
      visionFallback: campaignVisionModels()[1] || null,
    },
    budget: { imageCap: campaignImageCap(), usd: campaignBudgetUsd() },
    scheduler:
      "Monday 9:00 AM America/New_York, with up to 15 minutes of Hobby schedule jitter. Graphics continue one at a time on the server.",
    cronConfigured: Boolean(process.env.CRON_SECRET?.trim()),
  })
}

export async function POST(request: Request) {
  const denied = await unauthorizedIfNotAdmin()
  if (denied) return denied
  try {
    const body = await request.json().catch(() => ({}))
    const action = String(body.action || "start")
    if (action === "enabled") {
      const state = await setAutomationEnabled(Boolean(body.enabled))
      return NextResponse.json({ ok: true, state })
    }
    if (action === "retry") {
      if (!body.batchId) {
        return NextResponse.json({ error: "batchId required" }, { status: 400 })
      }
      await enqueueBatchGraphics(String(body.batchId))
      const chained = continueAutomation(request)
      const state = await loadAutomation()
      return NextResponse.json({
        ok: true,
        state,
        message: chained
          ? "Retrying unfinished graphics on the server."
          : "Retry is queued, but CRON_SECRET is missing so the server cannot continue on its own.",
      })
    }
    const result = await runCampaignAutomationStep({ manual: true })
    if (result.continue) continueAutomation(request)
    return NextResponse.json({
      ok: result.ok,
      state: result.state,
      batch: result.batch,
      message: result.message,
      action: result.action,
    })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not update automation" },
      { status: 500 }
    )
  }
}
