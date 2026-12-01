import { NextResponse } from "next/server"
import { unauthorizedIfNotAdmin } from "@/lib/require-admin-api"
import {
  batchUpdateCampaignLogoSizes,
  setCampaignLogoPlacement,
} from "@/lib/weekly-campaigns/edit"
import type { CampaignLogoPlacement, CampaignLogoSize } from "@/lib/weekly-campaigns/types"

export const maxDuration = 120

function parsePlacement(v: unknown): CampaignLogoPlacement | null {
  return v === "bottom-left" || v === "bottom-right" || v === "auto" ? v : null
}

function parseSize(v: unknown): CampaignLogoSize | null {
  return v === "small" || v === "medium" || v === "large" ? v : null
}

export async function POST(request: Request) {
  const denied = await unauthorizedIfNotAdmin()
  if (denied) return denied
  try {
    const body = await request.json()
    const batchId = String(body.batchId || "").trim()
    const campaignId = String(body.campaignId || "").trim()
    const action = String(body.action || "set").trim()
    if (!batchId || !campaignId) {
      return NextResponse.json({ error: "batchId and campaignId required" }, { status: 400 })
    }

    if (action === "batch-update") {
      const size = parseSize(body.size) || "medium"
      const placement = parsePlacement(body.placement) || undefined
      const result = await batchUpdateCampaignLogoSizes({
        batchId,
        campaignId,
        size,
        placement,
      })
      return NextResponse.json({ ok: true, ...result })
    }

    const placement = parsePlacement(body.placement)
    const size = parseSize(body.size)
    if (!placement && !size) {
      return NextResponse.json(
        { error: "placement (auto|bottom-left|bottom-right) and/or size (small|medium|large) required" },
        { status: 400 }
      )
    }
    const postId = body.postId !== undefined ? String(body.postId || "").trim() : undefined
    const batch = await setCampaignLogoPlacement({
      batchId,
      campaignId,
      postId: postId || undefined,
      placement: placement || undefined,
      size: size || undefined,
      recompose: body.recompose !== false,
    })
    return NextResponse.json({ ok: true, batch })
  } catch (err) {
    console.error("[admin/weekly-campaigns/logo-placement]", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not update logo" },
      { status: 500 }
    )
  }
}
