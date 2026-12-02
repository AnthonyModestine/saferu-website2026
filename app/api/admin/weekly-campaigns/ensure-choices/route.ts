import { NextResponse } from "next/server"
import { unauthorizedIfNotAdmin } from "@/lib/require-admin-api"
import { ensureThreeCampaignChoices } from "@/lib/weekly-campaigns/replace-article"

export const maxDuration = 180

export async function POST(request: Request) {
  const denied = await unauthorizedIfNotAdmin()
  if (denied) return denied
  try {
    const body = await request.json().catch(() => ({}))
    const batchId = String(body.batchId || "").trim()
    const result = await ensureThreeCampaignChoices(batchId || undefined)
    return NextResponse.json({
      ok: true,
      batch: result.batch,
      choices: result.choices,
      added: result.added,
      message:
        result.added > 0
          ? "A new article is ready. Its pictures will be made on Monday."
          : result.choices >= 3
            ? "You have three articles to choose from."
            : `There are ${result.choices} articles to choose from right now.`,
    })
  } catch (err) {
    console.error("[admin/weekly-campaigns/ensure-choices]", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not add the missing article" },
      { status: 500 }
    )
  }
}
