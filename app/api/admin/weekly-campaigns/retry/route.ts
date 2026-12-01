import { NextResponse } from "next/server"
import { unauthorizedIfNotAdmin } from "@/lib/require-admin-api"
import { continueAutomation } from "@/lib/weekly-campaigns/kick"
import { retryCampaignPost } from "@/lib/weekly-campaigns/render-post"
import { enqueueBatchGraphics } from "@/lib/weekly-campaigns/run-job"

export const maxDuration = 300

export async function POST(request: Request) {
  const denied = await unauthorizedIfNotAdmin()
  if (denied) return denied
  try {
    const body = await request.json()
    const batchId = String(body.batchId || "").trim()
    const campaignId = String(body.campaignId || "").trim()
    const postId = String(body.postId || "").trim()
    const revisionInstructions =
      body.revisionInstructions !== undefined
        ? String(body.revisionInstructions)
        : undefined
    if (!batchId || !campaignId || !postId) {
      return NextResponse.json(
        { error: "batchId, campaignId, and postId required" },
        { status: 400 }
      )
    }
    // Preview force-fail header (x-saferu-campaign-test-force-fail) removed before Production.
    const result = await retryCampaignPost({
      batchId,
      campaignId,
      postId,
      revisionInstructions,
    })
    if (result.queued) {
      await enqueueBatchGraphics(batchId)
      continueAutomation(request)
    }
    return NextResponse.json({
      ok: true,
      batch: result.batch,
      queued: result.queued,
      message: result.already
        ? "This graphic is already generating. The page will update when it finishes."
        : result.queued
          ? "This graphic is queued behind one that is already generating."
          : "Graphic ready.",
    })
  } catch (err) {
    console.error("[admin/weekly-campaigns/retry]", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Retry failed" },
      { status: 500 }
    )
  }
}
