import { NextResponse } from "next/server"
import { unauthorizedIfNotAdmin } from "@/lib/require-admin-api"
import { setCampaignLogoPlacement } from "@/lib/weekly-campaigns/edit"

export const maxDuration = 60

export async function POST(request: Request) {
  const denied = await unauthorizedIfNotAdmin()
  if (denied) return denied
  try {
    const body = await request.json()
    const batchId = String(body.batchId || "").trim()
    const campaignId = String(body.campaignId || "").trim()
    const postId = body.postId !== undefined ? String(body.postId || "").trim() : undefined
    const placement =
      body.placement === "bottom-left" || body.placement === "bottom-right"
        ? body.placement
        : null
    if (!batchId || !campaignId || !placement) {
      return NextResponse.json(
        { error: "batchId, campaignId, and placement (bottom-left|bottom-right) required" },
        { status: 400 }
      )
    }
    const batch = await setCampaignLogoPlacement({
      batchId,
      campaignId,
      postId: postId || undefined,
      placement,
      recompose: body.recompose !== false,
    })
    return NextResponse.json({ ok: true, batch })
  } catch (err) {
    console.error("[admin/weekly-campaigns/logo-placement]", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not update logo placement" },
      { status: 500 }
    )
  }
}
