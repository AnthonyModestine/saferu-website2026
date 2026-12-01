import { NextResponse } from "next/server"
import { unauthorizedIfNotAdmin } from "@/lib/require-admin-api"
import { continueAutomation } from "@/lib/weekly-campaigns/kick"
import { ensureThreeCampaignChoices } from "@/lib/weekly-campaigns/replace-article"
import { enqueueBatchGraphics } from "@/lib/weekly-campaigns/run-job"

export const maxDuration = 180

export async function POST(request: Request) {
  const denied = await unauthorizedIfNotAdmin()
  if (denied) return denied
  try {
    const body = await request.json().catch(() => ({}))
    const batchId = String(body.batchId || "").trim()
    const result = await ensureThreeCampaignChoices(batchId || undefined)
    if (result.added > 0) {
      await enqueueBatchGraphics(result.batch.id)
      continueAutomation(request)
    }
    return NextResponse.json({
      ok: true,
      batch: result.batch,
      choices: result.choices,
      added: result.added,
      message:
        result.choices >= 3
          ? "You have three articles to choose from. Images for the new one are starting."
          : `There are ${result.choices} articles to choose from right now.`,
    })
  } catch (err) {
    console.error("[admin/weekly-campaigns/ensure-choices]", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not add the missing article" },
      { status: 500 }
    )
  }
}
