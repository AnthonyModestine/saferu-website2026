import { NextResponse } from "next/server"
import { unauthorizedIfNotAdmin } from "@/lib/require-admin-api"
import {
  applyCampaignEditOps,
  editCampaignWithNaturalLanguage,
  selectCampaignForGraphics,
  undoDeleteCampaignPost,
  reorderCampaignPosts,
  duplicateCampaignPost,
} from "@/lib/weekly-campaigns/edit"
import type { CampaignEditOp } from "@/lib/weekly-campaigns/types"

export const maxDuration = 120

export async function POST(request: Request) {
  const denied = await unauthorizedIfNotAdmin()
  if (denied) return denied
  try {
    const body = await request.json()
    const batchId = String(body.batchId || "").trim()
    const campaignId = String(body.campaignId || "").trim()
    const action = String(body.action || "nl").trim()
    if (!batchId || !campaignId) {
      return NextResponse.json({ error: "batchId and campaignId required" }, { status: 400 })
    }

    if (action === "select") {
      const batch = await selectCampaignForGraphics({ batchId, campaignId })
      return NextResponse.json({ ok: true, batch })
    }

    if (action === "undo-delete") {
      const batch = await undoDeleteCampaignPost({ batchId, campaignId })
      return NextResponse.json({ ok: true, batch })
    }

    if (action === "reorder") {
      const postIds = Array.isArray(body.postIds)
        ? body.postIds.map((id: unknown) => String(id))
        : []
      const batch = await reorderCampaignPosts({ batchId, campaignId, postIds })
      return NextResponse.json({ ok: true, batch })
    }

    if (action === "duplicate") {
      const postId = String(body.postId || "").trim()
      if (!postId) {
        return NextResponse.json({ error: "postId required" }, { status: 400 })
      }
      const batch = await duplicateCampaignPost({ batchId, campaignId, postId })
      return NextResponse.json({ ok: true, batch })
    }

    if (action === "ops") {
      const ops = (Array.isArray(body.ops) ? body.ops : []) as CampaignEditOp[]
      const batch = await applyCampaignEditOps({ batchId, campaignId, ops })
      return NextResponse.json({ ok: true, batch })
    }

    // Default: natural-language editor
    const instruction = String(body.instruction || "").trim()
    if (!instruction) {
      return NextResponse.json({ error: "instruction required" }, { status: 400 })
    }
    const result = await editCampaignWithNaturalLanguage({
      batchId,
      campaignId,
      instruction,
    })
    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    console.error("[admin/weekly-campaigns/edit]", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Edit failed" },
      { status: 500 }
    )
  }
}
