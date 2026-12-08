import { NextResponse } from "next/server"
import { unauthorizedIfNotAdmin } from "@/lib/require-admin-api"
import {
  renderNextPendingPost,
  renderNextPendingPostInBatch,
  renderWeeklyCampaignPost,
} from "@/lib/weekly-campaigns/render-post"
import { sanitizeCampaignError } from "@/lib/weekly-campaigns/sanitize"
import type { CampaignLogoPlacement } from "@/lib/weekly-campaigns/types"

export const maxDuration = 300

export async function POST(request: Request) {
  const denied = await unauthorizedIfNotAdmin()
  if (denied) return denied
  try {
    const body = await request.json()
    const batchId = String(body.batchId || "").trim()
    const campaignId = String(body.campaignId || "").trim()
    const postId = body.postId !== undefined ? String(body.postId || "").trim() : ""
    const scopeAll = body.scope === "all" || body.allCampaigns === true

    if (!batchId) {
      return NextResponse.json({ error: "batchId required" }, { status: 400 })
    }

    // Auto-generate across every campaign in the batch (one post per call).
    if (scopeAll && !postId) {
      const result = await renderNextPendingPostInBatch(batchId)
      return NextResponse.json({ ok: true, ...result })
    }

    if (!campaignId) {
      return NextResponse.json({ error: "batchId and campaignId required" }, { status: 400 })
    }

    // Individual post render / regenerate
    if (postId) {
      const placement =
        body.logoPlacement === "bottom-left" || body.logoPlacement === "bottom-right"
          ? (body.logoPlacement as CampaignLogoPlacement)
          : undefined
      const batch = await renderWeeklyCampaignPost({
        batchId,
        campaignId,
        postId,
        revisionInstructions:
          body.revisionInstructions !== undefined
            ? String(body.revisionInstructions)
            : undefined,
        logoPlacement: placement,
      })
      return NextResponse.json({ ok: true, batch, rendered: true })
    }

    const result = await renderNextPendingPost(batchId, campaignId)
    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    const message = sanitizeCampaignError(err, "Failed to render graphic")
    if (/already generating/i.test(message)) {
      return NextResponse.json({ ok: false, busy: true, error: message })
    }
    console.error("[admin/weekly-campaigns/render]", err)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
