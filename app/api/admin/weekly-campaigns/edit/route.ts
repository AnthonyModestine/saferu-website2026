import { NextResponse } from "next/server"
import { unauthorizedIfNotAdmin } from "@/lib/require-admin-api"
import {
  applyCampaignEditOps,
  editCampaignWithNaturalLanguage,
  selectCampaignForGraphics,
  undoDeleteCampaignPost,
  reorderCampaignPosts,
  duplicateCampaignPost,
  duplicateCampaignAsEditableDraft,
  updateCampaignPostMessage,
  flagStaleYearPosts,
} from "@/lib/weekly-campaigns/edit"
import { captionAdjustment } from "@/lib/weekly-campaigns/caption-adjustments"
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

    if (action === "duplicate-as-draft") {
      const batch = await duplicateCampaignAsEditableDraft({ batchId, campaignId })
      return NextResponse.json({ ok: true, batch })
    }

    if (action === "adjust-caption") {
      const postId = String(body.postId || "").trim()
      const adjustment = captionAdjustment(String(body.style || ""))
      if (!postId || !adjustment) {
        return NextResponse.json({ error: "postId and a caption style are required" }, { status: 400 })
      }
      const batch = await updateCampaignPostMessage({
        batchId,
        campaignId,
        postId,
        rewrite: true,
        fields: ["caption"],
        instructions: adjustment.instructions,
      })
      return NextResponse.json({ ok: true, batch })
    }

    if (action === "update-message") {
      const postId = String(body.postId || "").trim()
      if (!postId) {
        return NextResponse.json({ error: "postId required" }, { status: 400 })
      }
      const batch = await updateCampaignPostMessage({
        batchId,
        campaignId,
        postId,
        headline: body.headline !== undefined ? String(body.headline) : undefined,
        message: body.message !== undefined ? String(body.message) : undefined,
        caption: body.caption !== undefined ? String(body.caption) : undefined,
        rewrite: Boolean(body.rewrite),
        instructions: body.instructions ? String(body.instructions) : undefined,
        fields: Array.isArray(body.fields)
          ? body.fields.filter(
              (f: unknown): f is "headline" | "message" | "caption" =>
                f === "headline" || f === "message" || f === "caption"
            )
          : undefined,
      })
      return NextResponse.json({ ok: true, batch })
    }

    if (action === "flag-stale-year") {
      const result = await flagStaleYearPosts({ batchId, campaignId })
      return NextResponse.json({ ok: true, ...result })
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
