import { NextResponse } from "next/server"
import { requireGraphicStudioAccess } from "@/lib/graphic-studio/api-auth"
import { storeGraphicStudioImageFromDataUrl } from "@/lib/graphic-studio/store-image"
import { getGraphicStudioRecord, markGraphicSaved } from "@/lib/graphic-studio-store"
import { recordVoiceSignal } from "@/lib/agency-voice-memory"
import { recordGraphicQualityEvent } from "@/lib/graphic-studio/quality-metrics"

export const maxDuration = 60

export async function POST(request: Request) {
  const auth = await requireGraphicStudioAccess(request, "pio-graphic-save", 40, 80)
  if (auth instanceof NextResponse) return auth
  const { session } = auth

  try {
    const body = await request.json()
    const graphicId = String(body.graphicId || "").trim()
    const imageDataUrl = String(body.imageDataUrl || "").trim()
    if (!graphicId || !imageDataUrl.startsWith("data:image/")) {
      return NextResponse.json(
        { error: "A graphic id and image are required to save." },
        { status: 400 }
      )
    }

    const existing = await getGraphicStudioRecord(graphicId)
    if (existing && existing.user_id.trim().toLowerCase() !== session.email.trim().toLowerCase()) {
      return NextResponse.json({ error: "Graphic not found." }, { status: 404 })
    }

    const stored = await storeGraphicStudioImageFromDataUrl(graphicId, imageDataUrl)
    const record = await markGraphicSaved({
      graphicId,
      userEmail: session.email,
      imageUrl: stored.url,
      headline: typeof body.headline === "string" ? body.headline : undefined,
      message: typeof body.message === "string" ? body.message : undefined,
      caption: typeof body.caption === "string" ? body.caption : undefined,
      topic: typeof body.topic === "string" ? body.topic : undefined,
      category: typeof body.category === "string" ? body.category : undefined,
      style: typeof body.style === "string" ? body.style : undefined,
    })

    if (!record) {
      return NextResponse.json({ error: "Could not save this graphic." }, { status: 500 })
    }

    const caption = typeof body.caption === "string" ? body.caption.trim() : ""
    if (caption.length >= 40) {
      void recordVoiceSignal({
        memberId: session.memberId,
        kind: "saved_example",
        detail: caption.slice(0, 400),
        meta: "graphic_studio",
      })
    }

    recordGraphicQualityEvent({
      at: new Date().toISOString(),
      result: "success",
      downloaded: true,
    })

    return NextResponse.json({
      ok: true,
      graphicId: record.graphic_id,
      imageUrl: record.image_url,
      savedAt: record.saved_at,
    })
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    console.error("[api/pio/graphic-studio/save]", detail)
    // Only surface the actionable, non-sensitive validation messages from store-image.
    const safe =
      /too large|too small|Invalid graphic image data/i.test(detail)
        ? detail
        : /Image storage is not linked/i.test(detail)
          ? "Saving is temporarily unavailable. Your graphic is still on screen — download it, then try Save again later."
          : "Failed to save graphic. Please try again."
    return NextResponse.json({ error: safe }, { status: 500 })
  }
}
