import { NextResponse } from "next/server"
import { unauthorizedIfNotAdmin } from "@/lib/require-admin-api"
import { addCampaignPosts } from "@/lib/weekly-campaigns/edit"

export const maxDuration = 120

export async function POST(request: Request) {
  const denied = await unauthorizedIfNotAdmin()
  if (denied) return denied
  try {
    const body = await request.json()
    const batchId = String(body.batchId || "").trim()
    const campaignId = String(body.campaignId || "").trim()
    const mode =
      body.mode === "suggest" || body.mode === "topics" || body.mode === "custom"
        ? body.mode
        : "suggest"
    if (!batchId || !campaignId) {
      return NextResponse.json({ error: "batchId and campaignId required" }, { status: 400 })
    }
    const batch = await addCampaignPosts({
      batchId,
      campaignId,
      mode,
      topics: Array.isArray(body.topics)
        ? body.topics.map((t: unknown) => String(t).trim()).filter(Boolean)
        : undefined,
      customPosts: Array.isArray(body.customPosts) ? body.customPosts : undefined,
      count: body.count !== undefined ? Number(body.count) : undefined,
    })
    return NextResponse.json({ ok: true, batch })
  } catch (err) {
    console.error("[admin/weekly-campaigns/add-post]", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not add posts" },
      { status: 500 }
    )
  }
}
