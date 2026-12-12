import { NextRequest, NextResponse } from "next/server"
import { recordEvent } from "@/lib/metrics"
import type { TrackEvent } from "@/lib/metrics"
import { recordContentEvent, parseContentPath, isContentLibraryPath } from "@/lib/content-analytics"
import { getMemberSession } from "@/lib/member-session"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"
import { locationFromVercelHeaders } from "@/lib/ip-location"
import { recordSitePageView } from "@/lib/site-traffic-store"

export async function POST(request: NextRequest) {
  const ip = getClientIp(request)
  if (!checkRateLimit(`track:${ip}`, 120, 60 * 1000)) {
    return NextResponse.json({ ok: true })
  }

  try {
    const body = await request.json()
    const { event, path, name, postId, postTitle, source, sessionId, ...rest } = body as {
      event: TrackEvent
      path?: string
      name?: string
      postId?: string
      postTitle?: string
      source?: string
      sessionId?: string
      [key: string]: unknown
    }
    if (!event || typeof event !== "string") {
      return NextResponse.json({ error: "Missing or invalid event" }, { status: 400 })
    }
    const allowed: TrackEvent[] = ["page_view", "download", "copy", "log", "pio_generate", "signup"]
    if (!allowed.includes(event)) {
      return NextResponse.json({ error: "Invalid event type" }, { status: 400 })
    }
    const userAgent = request.headers.get("user-agent") ?? undefined
    let memberEmail: string | undefined
    try {
      const memberSession = await getMemberSession()
      memberEmail = memberSession?.email
    } catch (err) {
      console.error("[track] member session lookup failed", err)
    }
    const cleanPath =
      typeof path === "string"
        ? path.trim().split(/[?#]/)[0]?.replace(/\/+$/, "") || (path.trim().startsWith("/") ? "/" : undefined)
        : undefined
    recordEvent({
      event,
      path: cleanPath,
      name,
      postId,
      postTitle,
      source,
      ip,
      userAgent,
      ...rest,
    })

    if (event === "page_view") {
      try {
        const place = locationFromVercelHeaders(request.headers)
        await recordSitePageView({ path: cleanPath, ip, city: place.city, country: place.country })
      } catch (err) {
        console.error("[track] site page view", err)
      }
    }

    // Content Library analytics only — ignore Press Center, admin, account, etc.
    if (
      (event === "page_view" || event === "copy" || event === "download") &&
      cleanPath &&
      isContentLibraryPath(cleanPath)
    ) {
      const parsed = parseContentPath(cleanPath)
      await recordContentEvent({
        eventType: event,
        path: cleanPath,
        postId,
        postTitle,
        sessionId: typeof sessionId === "string" ? sessionId.slice(0, 80) : undefined,
        memberEmail,
        categoryId: parsed.categoryId,
        subcategoryId: parsed.subcategoryId,
        articleId: parsed.articleId,
        articleTitle: postTitle,
        ip,
      })
    }

    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 })
  }
}
