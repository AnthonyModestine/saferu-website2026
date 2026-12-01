import { NextResponse } from "next/server"
import { unauthorizedIfNotAdmin } from "@/lib/require-admin-api"
import {
  decideWeeklyCampaign,
  recoverRejectedCampaign,
} from "@/lib/weekly-campaigns/publish"
import type { CampaignIntendedPublishPreset } from "@/lib/weekly-campaigns/types"

const PRESETS: CampaignIntendedPublishPreset[] = [
  "next_week",
  "two_weeks",
  "next_month",
  "custom",
  "none",
]

export async function POST(request: Request) {
  const denied = await unauthorizedIfNotAdmin()
  if (denied) return denied
  try {
    const body = await request.json()
    const batchId = String(body.batchId || "").trim()
    const campaignId = String(body.campaignId || "").trim()
    if (!batchId || !campaignId) {
      return NextResponse.json(
        { error: "batchId and campaignId required" },
        { status: 400 }
      )
    }

    if (body.action === "recover") {
      const batch = await recoverRejectedCampaign({ batchId, campaignId })
      return NextResponse.json({ ok: true, batch })
    }

    const decision =
      body.decision === "approve" ||
      body.decision === "reject" ||
      body.decision === "save" ||
      body.decision === "unsave"
        ? body.decision
        : null
    if (!decision) {
      return NextResponse.json(
        { error: "decision (approve|reject|save|unsave) required" },
        { status: 400 }
      )
    }

    const presetRaw = String(body.intendedPublishPreset || "none")
    const intendedPublishPreset = PRESETS.includes(
      presetRaw as CampaignIntendedPublishPreset
    )
      ? (presetRaw as CampaignIntendedPublishPreset)
      : "none"

    const result = await decideWeeklyCampaign({
      batchId,
      campaignId,
      decision,
      intendedPublishPreset,
      intendedPublishAt:
        body.intendedPublishAt !== undefined
          ? body.intendedPublishAt
            ? String(body.intendedPublishAt)
            : null
          : undefined,
    })
    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    console.error("[admin/weekly-campaigns/decide]", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to decide campaign" },
      { status: 500 }
    )
  }
}
