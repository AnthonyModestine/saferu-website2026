import { NextResponse } from "next/server"
import { unauthorizedIfNotAdmin } from "@/lib/require-admin-api"
import { expandCampaignFromNotes } from "@/lib/weekly-campaigns/edit"

export const maxDuration = 120

export async function POST(request: Request) {
  const denied = await unauthorizedIfNotAdmin()
  if (denied) return denied
  try {
    const body = await request.json()
    const batchId = String(body.batchId || "").trim()
    const campaignId = String(body.campaignId || "").trim()
    const editorNotes =
      body.editorNotes !== undefined ? String(body.editorNotes) : undefined
    if (!batchId || !campaignId) {
      return NextResponse.json({ error: "batchId and campaignId required" }, { status: 400 })
    }
    const batch = await expandCampaignFromNotes({ batchId, campaignId, editorNotes })
    return NextResponse.json({ ok: true, batch })
  } catch (err) {
    console.error("[admin/weekly-campaigns/expand]", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not add posts from notes" },
      { status: 500 }
    )
  }
}
