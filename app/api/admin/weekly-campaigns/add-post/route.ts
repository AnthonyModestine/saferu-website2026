import { NextResponse } from "next/server"
import { unauthorizedIfNotAdmin } from "@/lib/require-admin-api"
import {
  addCampaignPosts,
  clearProposedCampaignPosts,
  confirmProposedCampaignPosts,
  proposeCampaignPosts,
} from "@/lib/weekly-campaigns/edit"
import { continueAutomation } from "@/lib/weekly-campaigns/kick"
import { enqueueBatchGraphics } from "@/lib/weekly-campaigns/run-job"

export const maxDuration = 180

export async function POST(request: Request) {
  const denied = await unauthorizedIfNotAdmin()
  if (denied) return denied
  try {
    const body = await request.json()
    const batchId = String(body.batchId || "").trim()
    const campaignId = String(body.campaignId || "").trim()
    const action = String(body.action || "add").trim()
    if (!batchId || !campaignId) {
      return NextResponse.json({ error: "batchId and campaignId required" }, { status: 400 })
    }

    if (action === "propose") {
      const intent =
        body.intent === "topics" ||
        body.intent === "related" ||
        body.intent === "different" ||
        body.intent === "custom" ||
        body.intent === "suggest"
          ? body.intent
          : "suggest"
      const result = await proposeCampaignPosts({
        batchId,
        campaignId,
        count: Number(body.count) || 1,
        intent,
        instructions: body.instructions ? String(body.instructions) : undefined,
        topics: Array.isArray(body.topics)
          ? body.topics.map((t: unknown) => String(t).trim()).filter(Boolean)
          : undefined,
      })
      return NextResponse.json({ ok: true, ...result })
    }

    if (action === "confirm") {
      const batch = await confirmProposedCampaignPosts({
        batchId,
        campaignId,
        posts: Array.isArray(body.posts) ? body.posts : undefined,
      })
      await enqueueBatchGraphics(batchId)
      continueAutomation(request)
      return NextResponse.json({ ok: true, batch })
    }

    if (action === "clear-proposals") {
      const batch = await clearProposedCampaignPosts({ batchId, campaignId })
      return NextResponse.json({ ok: true, batch })
    }

    // Legacy direct-add (skip review)
    const mode =
      body.mode === "suggest" || body.mode === "topics" || body.mode === "custom"
        ? body.mode
        : "suggest"
    const batch = await addCampaignPosts({
      batchId,
      campaignId,
      mode,
      topics: Array.isArray(body.topics)
        ? body.topics.map((t: unknown) => String(t).trim()).filter(Boolean)
        : undefined,
      customPosts: Array.isArray(body.customPosts) ? body.customPosts : undefined,
      count: body.count !== undefined ? Number(body.count) : undefined,
      instructions: body.instructions ? String(body.instructions) : undefined,
    })
    await enqueueBatchGraphics(batchId)
    continueAutomation(request)
    return NextResponse.json({ ok: true, batch })
  } catch (err) {
    console.error("[admin/weekly-campaigns/add-post]", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not add posts" },
      { status: 500 }
    )
  }
}
