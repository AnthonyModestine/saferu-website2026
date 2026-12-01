import { NextResponse } from "next/server"
import { unauthorizedIfNotAdmin } from "@/lib/require-admin-api"
import { replaceCampaignPost } from "@/lib/weekly-campaigns/edit"
import { continueAutomation } from "@/lib/weekly-campaigns/kick"
import { enqueueBatchGraphics } from "@/lib/weekly-campaigns/run-job"

export const maxDuration = 120

export async function POST(request: Request) {
  const denied = await unauthorizedIfNotAdmin()
  if (denied) return denied
  try {
    const body = await request.json()
    const batchId = String(body.batchId || "").trim()
    const campaignId = String(body.campaignId || "").trim()
    const postId = String(body.postId || "").trim()
    if (!batchId || !campaignId || !postId) {
      return NextResponse.json(
        { error: "batchId, campaignId, and postId required" },
        { status: 400 }
      )
    }
    const batch = await replaceCampaignPost({
      batchId,
      campaignId,
      postId,
      instructions:
        "The editor deleted this post. Replace it with a different safety lesson that still serves the goal of this article. Write it in that department's voice, with a different sentence shape from the other posts. Do not reuse this topic or headline.",
    })
    await enqueueBatchGraphics(batchId)
    continueAutomation(request)
    return NextResponse.json({
      ok: true,
      batch,
      message: "That post was removed. A new one is in its place and its image is starting.",
    })
  } catch (err) {
    console.error("[admin/weekly-campaigns/delete-post]", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not delete post" },
      { status: 500 }
    )
  }
}
