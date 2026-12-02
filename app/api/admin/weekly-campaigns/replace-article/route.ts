import { NextResponse } from "next/server"
import { unauthorizedIfNotAdmin } from "@/lib/require-admin-api"
import { replaceCampaignWithNewArticle } from "@/lib/weekly-campaigns/replace-article"

export const maxDuration = 180

export async function POST(request: Request) {
  const denied = await unauthorizedIfNotAdmin()
  if (denied) return denied
  try {
    const body = await request.json()
    const batchId = String(body.batchId || "").trim()
    const campaignId = String(body.campaignId || "").trim()
    if (!batchId || !campaignId) {
      return NextResponse.json({ error: "batchId and campaignId required" }, { status: 400 })
    }
    const result = await replaceCampaignWithNewArticle({ batchId, campaignId })
    return NextResponse.json({
      ok: true,
      batch: result.batch,
      campaignId: result.campaignId,
      message:
        result.choices >= 3
          ? "A new article is in its place. Its pictures will be made on Monday."
          : `A new article is in its place. There are ${result.choices} to choose from right now. Pictures will be made on Monday.`,
    })
  } catch (err) {
    console.error("[admin/weekly-campaigns/replace-article]", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not replace the article" },
      { status: 500 }
    )
  }
}
