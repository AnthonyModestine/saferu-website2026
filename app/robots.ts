import type { MetadataRoute } from "next"
import { CANONICAL_ORIGIN, isPreviewOrVercelAppHost } from "@/lib/seo-shared"

/** Runtime evaluation so SAFERU_FORCE_NOINDEX / NEXT_PUBLIC_APP_URL apply without rebuild quirks. */
export const dynamic = "force-dynamic"

/**
 * AI / crawler policy (intentional):
 * - Allow major search crawlers and AI *browsing* assistants on public marketing + library.
 * - Disallow common AI *training* scrapers (aligned with prior Squarespace posture for training).
 * - Preview / *.vercel.app deployments: disallow all indexing.
 * - Never allow admin, API, auth, or /pio-tool.
 */
const PRIVATE_DISALLOW = [
  "/admin",
  "/api/",
  "/pio-tool",
  "/account",
  "/sign-in",
  "/sign-up",
  "/reset-password",
  "/verify-email",
  "/forgot-password",
  "/member-site",
]

/** Training-oriented scrapers — not search discovery bots. */
const AI_TRAINING_DISALLOW_AGENTS = [
  "GPTBot",
  "CCBot",
  "Google-Extended",
  "anthropic-ai",
  "ClaudeBot",
  "Bytespider",
  "FacebookBot",
]

function isNonIndexableDeployment(): boolean {
  // Preview builds must never be submitted to search engines.
  if (process.env.VERCEL_ENV === "preview") return true
  // Temporary launch hold: keep Production noindex until final SEO go-live.
  const force = (process.env.SAFERU_FORCE_NOINDEX || "").trim().toLowerCase()
  if (force === "1" || force === "true" || force === "yes") return true
  // If the configured public app URL is still a *.vercel.app alias, treat the
  // whole deployment as non-canonical (pre-cutover). After DNS cutover,
  // NEXT_PUBLIC_APP_URL should be https://saferu.com — do NOT key off VERCEL_URL
  // alone (it remains *.vercel.app even with a custom domain).
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "").toLowerCase()
  if (appUrl.includes("vercel.app")) return true
  if (!appUrl && isPreviewOrVercelAppHost(process.env.VERCEL_URL)) return true
  return false
}

export default function robots(): MetadataRoute.Robots {
  if (isNonIndexableDeployment()) {
    return {
      rules: {
        userAgent: "*",
        disallow: "/",
      },
      // Point sitemap at permanent host; do not advertise Preview as indexable.
      sitemap: `${CANONICAL_ORIGIN}/sitemap.xml`,
    }
  }

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: PRIVATE_DISALLOW,
      },
      // Search / answer browsing (allow public surface; private paths still disallowed)
      {
        userAgent: "Googlebot",
        allow: "/",
        disallow: PRIVATE_DISALLOW,
      },
      {
        userAgent: "Bingbot",
        allow: "/",
        disallow: PRIVATE_DISALLOW,
      },
      {
        userAgent: "DuckDuckBot",
        allow: "/",
        disallow: PRIVATE_DISALLOW,
      },
      // OAI / Perplexity browsing user-agents (not GPTBot training)
      {
        userAgent: "OAI-SearchBot",
        allow: "/",
        disallow: PRIVATE_DISALLOW,
      },
      {
        userAgent: "ChatGPT-User",
        allow: "/",
        disallow: PRIVATE_DISALLOW,
      },
      {
        userAgent: "PerplexityBot",
        allow: "/",
        disallow: PRIVATE_DISALLOW,
      },
      ...AI_TRAINING_DISALLOW_AGENTS.map((userAgent) => ({
        userAgent,
        disallow: ["/"] as string[],
      })),
    ],
    sitemap: `${CANONICAL_ORIGIN}/sitemap.xml`,
    host: CANONICAL_ORIGIN,
  }
}
