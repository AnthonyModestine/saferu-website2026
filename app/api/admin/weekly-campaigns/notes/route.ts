import { NextResponse } from "next/server"
import { unauthorizedIfNotAdmin } from "@/lib/require-admin-api"
import { updateCampaignEditorNotes } from "@/lib/weekly-campaigns/edit"

export async function POST(request: Request) {
  const denied = await unauthorizedIfNotAdmin()
  if (denied) return denied
  try {
    const body = await request.json()
    const batchId = String(body.batchId || "").trim()
    const campaignId = String(body.campaignId || "").trim()
    const editorNotes = String(body.editorNotes ?? "")
    if (!batchId || !campaignId) {
      return NextResponse.json({ error: "batchId and campaignId required" }, { status: 400 })
    }
    const batch = await updateCampaignEditorNotes({ batchId, campaignId, editorNotes })
    return NextResponse.json({ ok: true, batch })
  } catch (err) {
    console.error("[admin/weekly-campaigns/notes]", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not save notes" },
      { status: 500 }
    )
  }
}
