import { NextResponse } from "next/server"
import { unauthorizedIfNotAdmin } from "@/lib/require-admin-api"
import {
  acceptReplaceCampaignPost,
  proposeReplaceCampaignPost,
  replaceCampaignPost,
} from "@/lib/weekly-campaigns/edit"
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
    const action = String(body.action || "propose").trim()
    if (!batchId || !campaignId || !postId) {
      return NextResponse.json(
        { error: "batchId, campaignId, and postId required" },
        { status: 400 }
      )
    }

    if (action === "accept" || action === "reject") {
      const batch = await acceptReplaceCampaignPost({
        batchId,
        campaignId,
        postId,
        accept: action === "accept",
      })
      if (action === "accept") {
        await enqueueBatchGraphics(batchId)
        continueAutomation(request)
      }
      return NextResponse.json({ ok: true, batch })
    }

    if (action === "immediate") {
      // Legacy: apply replacement immediately (clears graphic).
      const batch = await replaceCampaignPost({
        batchId,
        campaignId,
        postId,
        instructions: body.instructions ? String(body.instructions) : undefined,
        keepTopic: Boolean(body.keepTopic),
      })
      await enqueueBatchGraphics(batchId)
      continueAutomation(request)
      return NextResponse.json({ ok: true, batch })
    }

    const mode =
      body.mode === "topic" ||
      body.mode === "seasonal" ||
      body.mode === "different" ||
      body.mode === "suggest"
        ? body.mode
        : "suggest"
    const batch = await proposeReplaceCampaignPost({
      batchId,
      campaignId,
      postId,
      instructions: body.instructions ? String(body.instructions) : undefined,
      mode,
      topic: body.topic ? String(body.topic) : undefined,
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
