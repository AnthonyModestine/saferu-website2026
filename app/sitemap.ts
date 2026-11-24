import type { MetadataRoute } from "next"
import { getAppBaseUrl } from "@/lib/app-url"

function siteOrigin(): string {
  try {
    return getAppBaseUrl()
  } catch {
    return "https://saferu.com"
  }
}

/** Public marketing URLs for post-cutover SEO. Member/admin routes excluded. */
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = siteOrigin()
  const lastModified = new Date()
  const paths = [
    "/",
    "/pricing",
    "/about",
    "/contact",
    "/terms",
    "/privacy",
    "/templates",
    "/crime-prevention",
    "/fire-prevention",
    "/weather-preparedness",
    "/natural-disaster",
    "/community-awareness",
    "/whats-new",
  ]
  return paths.map((path) => ({
    url: `${origin}${path === "/" ? "" : path}`,
    lastModified,
    changeFrequency: path === "/" || path === "/pricing" ? "weekly" : "monthly",
    priority: path === "/" ? 1 : path === "/pricing" ? 0.9 : 0.6,
  }))
}
