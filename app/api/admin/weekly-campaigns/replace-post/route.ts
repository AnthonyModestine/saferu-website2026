import { NextResponse } from "next/server"
import { unauthorizedIfNotAdmin } from "@/lib/require-admin-api"
import { replaceCampaignPost } from "@/lib/weekly-campaigns/edit"

export const maxDuration = 120

export async function POST(request: Request) {
  const denied = await unauthorizedIfNotAdmin()
  if (denied) return denied
  try {
    const body = await request.json()
    const batchId = String(body.batchId || "").trim()
    const campaignId = String(body.campaignId || "").trim()
    const postId = String(body.postId || "").trim()
    const instructions =
      body.instructions !== undefined ? String(body.instructions) : undefined
    const keepTopic = Boolean(body.keepTopic)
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
      instructions,
      keepTopic,
    })
    return NextResponse.json({ ok: true, batch })
  } catch (err) {
    console.error("[admin/weekly-campaigns/replace-post]", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not replace post" },
      { status: 500 }
    )
  }
}
