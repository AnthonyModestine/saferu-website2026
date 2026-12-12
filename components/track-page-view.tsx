"use client"

import { useEffect } from "react"
import { usePathname } from "next/navigation"
import { track } from "@/lib/track"

export function TrackPageView() {
  const pathname = usePathname()
  useEffect(() => {
    if (!pathname) return
    if (pathname.startsWith("/admin") || pathname.startsWith("/api") || pathname.startsWith("/_next")) {
      return
    }
    const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname
    track("page_view", { path: normalized || "/" })
  }, [pathname])
  return null
}
