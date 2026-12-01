import { NextResponse } from "next/server"
import { unauthorizedIfNotAdmin } from "@/lib/require-admin-api"
import { retryCampaignPost } from "@/lib/weekly-campaigns/render-post"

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
    const batch = await retryCampaignPost({
      batchId,
      campaignId,
      postId,
      revisionInstructions,
    })
    return NextResponse.json({ ok: true, batch })
  } catch (err) {
    console.error("[admin/weekly-campaigns/retry]", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Retry failed" },
      { status: 500 }
    )
  }
}
