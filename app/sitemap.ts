import type { MetadataRoute } from "next"
import { ensureContentLoaded } from "@/lib/ensure-content-loaded"
import { getAllCategories } from "@/lib/content-merged"
import {
  getArticlePublicPath,
  getCategoryPublicPath,
  isFlatCategory,
} from "@/lib/category-layout"
import { resolveContentRedirect } from "@/lib/content-redirects"
import { absoluteCanonical, firstArticleImage, postImageEntries } from "@/lib/seo-shared"

/** Public marketing + legal paths (not gated). */
const MARKETING_PATHS: { path: string; priority: number; changeFrequency: MetadataRoute.Sitemap[0]["changeFrequency"] }[] = [
  { path: "/", priority: 1, changeFrequency: "weekly" },
  { path: "/pricing", priority: 0.9, changeFrequency: "weekly" },
  { path: "/templates", priority: 0.9, changeFrequency: "weekly" },
  { path: "/about", priority: 0.7, changeFrequency: "monthly" },
  { path: "/contact", priority: 0.6, changeFrequency: "monthly" },
  { path: "/terms", priority: 0.3, changeFrequency: "yearly" },
  { path: "/privacy", priority: 0.3, changeFrequency: "yearly" },
  // Public What's New hub (article detail pages are member-gated — excluded below)
  { path: "/whats-new", priority: 0.5, changeFrequency: "weekly" },
]

const LIBRARY_CATEGORY_IDS = new Set([
  "crime-prevention",
  "fire-prevention",
  "weather-preparedness",
  "natural-disaster",
  "community-awareness",
])

function entry(
  path: string,
  opts: {
    priority?: number
    changeFrequency?: MetadataRoute.Sitemap[0]["changeFrequency"]
    lastModified?: Date
    images?: string[]
  } = {}
): MetadataRoute.Sitemap[number] | null {
  // Skip paths that permanently redirect (duplicates / legacy)
  if (resolveContentRedirect(path)) return null
  const url = absoluteCanonical(path)
  return {
    url,
    ...(opts.lastModified ? { lastModified: opts.lastModified } : {}),
    changeFrequency: opts.changeFrequency ?? "monthly",
    priority: opts.priority ?? 0.6,
    ...(opts.images?.length ? { images: opts.images } : {}),
  }
}

/**
 * Dynamic sitemap of indexable public URLs.
 * Excludes: unpublished, admin, account, /pio-tool, API, redirected duplicates,
 * member-gated What's New article pages.
 * lastmod: omitted when no real timestamp exists (do not fake Date.now()).
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await ensureContentLoaded()

  const out: MetadataRoute.Sitemap = []
  const seen = new Set<string>()

  const push = (item: MetadataRoute.Sitemap[number] | null) => {
    if (!item || seen.has(item.url)) return
    seen.add(item.url)
    out.push(item)
  }

  for (const m of MARKETING_PATHS) {
    push(entry(m.path, { priority: m.priority, changeFrequency: m.changeFrequency }))
  }

  const categories = getAllCategories() // published-only articles

  for (const cat of categories) {
    if (!LIBRARY_CATEGORY_IDS.has(cat.id)) continue

    push(
      entry(getCategoryPublicPath(cat.id), {
        priority: 0.8,
        changeFrequency: "weekly",
      })
    )

    const flat = isFlatCategory(cat.id)

    for (const sub of cat.subcategories) {
      if (!flat) {
        push(
          entry(`/${cat.id}/${sub.id}`, {
            priority: 0.7,
            changeFrequency: "weekly",
          })
        )
      }

      for (const article of sub.articles) {
        const path = getArticlePublicPath(cat.id, sub.id, article.id)
        const images = postImageEntries(article)
          .slice(0, 8)
          .map((img) => (img.url.startsWith("http") ? img.url : absoluteCanonical(img.url)))
        // Prefer first graphic; include up to a few for image discovery
        const hero = firstArticleImage(article)
        const imageList =
          images.length > 0
            ? images
            : hero
              ? [hero.startsWith("http") ? hero : absoluteCanonical(hero)]
              : undefined

        push(
          entry(path, {
            priority: 0.65,
            changeFrequency: "monthly",
            images: imageList,
          })
        )
      }
    }
  }

  return out
}
