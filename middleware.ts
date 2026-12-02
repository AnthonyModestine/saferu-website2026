import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import { resolveContentRedirect } from "@/lib/content-redirects"

function isPreviewOrVercelApp(request: NextRequest): boolean {
  if (process.env.VERCEL_ENV === "preview") return true
  const host = (request.headers.get("host") || request.nextUrl.hostname || "").toLowerCase()
  return host.includes("vercel.app")
}

function forceNoIndexHold(): boolean {
  const v = (process.env.SAFERU_FORCE_NOINDEX || "").trim().toLowerCase()
  return v === "1" || v === "true" || v === "yes"
}

function shouldAttachNoIndex(request: NextRequest, pathname: string): boolean {
  if (isPreviewOrVercelApp(request) || forceNoIndexHold()) return true
  return pathname === "/pio-tool" || pathname.startsWith("/pio-tool/")
}

/**
 * Inject pathname for server layouts that need path-aware auth
 * (App Router layouts do not receive the URL otherwise).
 * Also apply permanent Content Library hierarchy redirects.
 * Preview / *.vercel.app hosts get X-Robots-Tag: noindex.
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  // Do NOT redirect www ↔ apex here. During nameserver propagation some resolvers
  // still reach Squarespace (apex→www 301). A Vercel www→apex 301 creates a loop.
  // Re-enable www→apex only after Google/Cloudflare/OpenDNS/local all serve Vercel NS.

  const redirectTo = resolveContentRedirect(pathname)
  if (redirectTo) {
    const url = request.nextUrl.clone()
    url.pathname = redirectTo
    const res = NextResponse.redirect(url, 308)
    if (shouldAttachNoIndex(request, pathname)) {
      res.headers.set("X-Robots-Tag", "noindex, nofollow")
    }
    return res
  }

  const requestHeaders = new Headers(request.headers)
  requestHeaders.set("x-pathname", pathname)
  const response = NextResponse.next({
    request: { headers: requestHeaders },
  })

  if (shouldAttachNoIndex(request, pathname)) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow")
  }

  // Keep one login working on both www.saferu.com and saferu.com.
  const host = (request.headers.get("host") || "").split(":")[0].toLowerCase()
  if (host === "saferu.com" || host === "www.saferu.com") {
    const sessionId = request.cookies.get("saferu_member_session")?.value
    if (sessionId) {
      response.cookies.set("saferu_member_session", sessionId, {
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        path: "/",
        domain: ".saferu.com",
        maxAge: 14 * 24 * 60 * 60,
      })
    }
  }

  return response
}

export const config = {
  matcher: [
    /*
     * Content Library paths + root-level legacy Squarespace article slugs
     * (e.g. /9pm-routine → /crime-prevention/vehicle-security/9pm-routine).
     * Exclude static assets, Next internals, and APIs.
     */
    "/((?!_next/static|_next/image|favicon.ico|api/|.*\\..*).*)",
  ],
}
