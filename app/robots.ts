import type { MetadataRoute } from "next"
import { getAppBaseUrl } from "@/lib/app-url"

function siteOrigin(): string {
  try {
    return getAppBaseUrl()
  } catch {
    // Build-time / misconfigured env: prefer future canonical, never localhost.
    return "https://saferu.com"
  }
}

export default function robots(): MetadataRoute.Robots {
  const origin = siteOrigin()
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/pricing", "/about", "/contact", "/terms", "/privacy", "/templates"],
        disallow: ["/admin", "/api/", "/pio-tool", "/account", "/sign-in", "/sign-up", "/reset-password"],
      },
    ],
    sitemap: `${origin}/sitemap.xml`,
  }
}
