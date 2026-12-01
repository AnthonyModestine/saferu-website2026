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
import { prepareBatchForManualRetry } from "@/lib/weekly-campaigns/render-post"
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
      const prepared = await prepareBatchForManualRetry(String(body.batchId))
      const enqueued = prepared.queued > 0 ? await enqueueBatchGraphics(String(body.batchId)) : { started: false }
      const chained = prepared.queued > 0 ? continueAutomation(request) : false
      const state = await loadAutomation()
      const message =
        prepared.queued > 0
          ? chained || enqueued.started
            ? `Retrying ${prepared.queued} unfinished graphic${prepared.queued === 1 ? "" : "s"}. This page will update as each one finishes.`
            : `Queued ${prepared.queued} graphic${prepared.queued === 1 ? "" : "s"}, but the server could not start a new worker because one is already running.`
          : prepared.busy
            ? "A graphic is already generating. This page will update when it finishes."
            : "There are no failed graphics to retry."
      return NextResponse.json({
        ok: true,
        state,
        batch: prepared.batch,
        queued: prepared.queued,
        message,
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
