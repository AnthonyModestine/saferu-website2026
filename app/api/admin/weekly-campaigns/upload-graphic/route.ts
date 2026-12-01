import { NextResponse } from "next/server"
import { unauthorizedIfNotAdmin } from "@/lib/require-admin-api"
import {
  acceptCampaignGraphicPreview,
  uploadCampaignGraphicPreview,
} from "@/lib/weekly-campaigns/edit"

export const maxDuration = 60

export async function POST(request: Request) {
  const denied = await unauthorizedIfNotAdmin()
  if (denied) return denied
  try {
    const body = await request.json()
    const batchId = String(body.batchId || "").trim()
    const campaignId = String(body.campaignId || "").trim()
    const postId = String(body.postId || "").trim()
    const action = String(body.action || "upload").trim()
    if (!batchId || !campaignId || !postId) {
      return NextResponse.json(
        { error: "batchId, campaignId, and postId required" },
        { status: 400 }
      )
    }

    if (action === "accept" || action === "reject") {
      const batch = await acceptCampaignGraphicPreview({
        batchId,
        campaignId,
        postId,
        accept: action === "accept",
      })
      return NextResponse.json({ ok: true, batch })
    }

    const imageDataUrl = String(body.imageDataUrl || "").trim()
    if (!imageDataUrl.startsWith("data:image/")) {
      return NextResponse.json({ error: "imageDataUrl (data:image/...) required" }, { status: 400 })
    }
    const batch = await uploadCampaignGraphicPreview({
      batchId,
      campaignId,
      postId,
      imageDataUrl,
      alreadyBranded: Boolean(body.alreadyBranded),
    })
    return NextResponse.json({ ok: true, batch })
  } catch (err) {
    console.error("[admin/weekly-campaigns/upload-graphic]", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Upload failed" },
      { status: 500 }
    )
  }
}
