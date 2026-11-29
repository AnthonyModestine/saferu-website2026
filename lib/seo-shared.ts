/**
 * Client-safe SEO helpers (no next/headers, no server-only imports).
 */

import type { Article, Category, Subcategory } from "@/lib/data/content-library"

/** Permanent public origin after domain cutover. Apex (no www). */
export const CANONICAL_ORIGIN = "https://saferu.com"

/** www → apex at DNS cutover; code always emits apex canonicals. */
export const WWW_POLICY =
  "Canonical host is https://saferu.com (apex). At cutover, 301 https://www.saferu.com → https://saferu.com."

export const DEFAULT_OG_IMAGE = "/images/saferu-logo.png"
export const DEFAULT_TITLE = "SaferU - Public Safety Content & Communications Platform"
export const DEFAULT_DESCRIPTION =
  "Ready-to-share public safety graphics and captions for police, fire, EMS, and emergency management — free Content Library plus Press Center for professional messaging."

export type RelatedLink = { href: string; title: string }

function normalizePath(path: string): string {
  if (!path || path === "/") return "/"
  const withSlash = path.startsWith("/") ? path : `/${path}`
  return withSlash.replace(/\/+$/, "") || "/"
}

export function absoluteCanonical(path: string): string {
  const p = normalizePath(path)
  return p === "/" ? CANONICAL_ORIGIN : `${CANONICAL_ORIGIN}${p}`
}

export function stripTitleNoise(title: string): string {
  return title.replace(/^#+\s*/, "").replace(/\s+/g, " ").trim()
}

export function truncateMeta(text: string, max = 158): string {
  const cleaned = text.replace(/\s+/g, " ").trim()
  if (cleaned.length <= max) return cleaned
  const slice = cleaned.slice(0, max - 1)
  const lastSpace = slice.lastIndexOf(" ")
  return `${(lastSpace > 80 ? slice.slice(0, lastSpace) : slice).trim()}…`
}

export function isPreviewOrVercelAppHost(host?: string | null): boolean {
  if (typeof process !== "undefined" && process.env.VERCEL_ENV === "preview") return true
  const h = (host || (typeof process !== "undefined" ? process.env.VERCEL_URL : "") || "").toLowerCase()
  return h.includes("vercel.app")
}

export function categorySeoTitle(categoryTitle: string): string {
  return `${stripTitleNoise(categoryTitle)} Content Library | SaferU`
}

export function subcategorySeoTitle(subTitle: string): string {
  return `${stripTitleNoise(subTitle)} Safety Posts for Agencies | SaferU`
}

export function articleSeoTitle(articleTitle: string): string {
  const topic = stripTitleNoise(articleTitle)
  return `${topic} Social Media Graphics & Captions | SaferU`
}

export function categorySeoDescription(category: Pick<Category, "title" | "description">): string {
  const base =
    category.description?.trim() ||
    `${category.title} tips and ready-to-share graphics for public safety agencies.`
  return truncateMeta(
    `${base} Free Content Library graphics and captions for police, fire, EMS, and EMA — download and share.`
  )
}

export function subcategorySeoDescription(
  subcategory: Pick<Subcategory, "title" | "description">,
  categoryTitle: string
): string {
  const base =
    subcategory.description?.trim() ||
    `${subcategory.title} safety posts for ${categoryTitle}.`
  return truncateMeta(
    `${base} Ready-to-share social media graphics and captions for public safety agencies.`
  )
}

export function articleSeoDescription(
  article: Pick<Article, "title" | "description">,
  categoryTitle: string
): string {
  const topic = stripTitleNoise(article.title)
  const base =
    article.description?.trim() ||
    `${topic} social media graphics and captions for ${categoryTitle}.`
  return truncateMeta(
    `${base} Free ready-to-share posts for police, fire, EMS, and emergency management agencies.`
  )
}

export function buildGraphicAlt(opts: {
  postTitle?: string | null
  articleTitle?: string | null
  categoryTitle?: string | null
  agencyOrSource?: string | null
}): string {
  const post = stripTitleNoise(opts.postTitle || "")
  const topic = stripTitleNoise(opts.articleTitle || "")
  const category = stripTitleNoise(opts.categoryTitle || "")
  const source = stripTitleNoise(opts.agencyOrSource || "")

  if (post && topic) {
    return source
      ? `${topic} – ${post} – ${source} – ready-to-share safety graphic`
      : `${topic} – ${post} – ready-to-share safety graphic`
  }
  if (post) {
    return `${post} – ready-to-share public safety graphic`
  }
  if (topic) {
    return category
      ? `${topic} (${category}) – ready-to-share safety graphic`
      : `${topic} – ready-to-share safety graphic`
  }
  if (category) return `${category} safety graphic for public safety agencies`
  return "Public safety social media graphic for agencies"
}

export function firstArticleImage(article: Article): string | null {
  for (const post of article.posts || []) {
    if (post.image?.trim()) return post.image.trim()
  }
  return null
}

export function siblingRelatedLinks(
  subcategory: Subcategory,
  currentArticleId: string,
  hrefFor: (articleId: string) => string,
  limit = 4
): RelatedLink[] {
  return subcategory.articles
    .filter((a) => a.id !== currentArticleId)
    .slice(0, limit)
    .map((a) => ({
      href: hrefFor(a.id),
      title: stripTitleNoise(a.title),
    }))
}

export function postImageEntries(article: Article): { url: string; title: string }[] {
  const out: { url: string; title: string }[] = []
  for (const post of article.posts || []) {
    if (!post.image?.trim()) continue
    out.push({
      url: post.image.trim(),
      title: stripTitleNoise(post.title || article.title),
    })
  }
  return out
}

export type BreadcrumbItem = { name: string; path: string }

export function organizationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "SaferU",
    url: CANONICAL_ORIGIN,
    logo: absoluteCanonical(DEFAULT_OG_IMAGE),
    email: "support@saferu.com",
    description: DEFAULT_DESCRIPTION,
  }
}

export function websiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "SaferU",
    url: CANONICAL_ORIGIN,
    description: DEFAULT_DESCRIPTION,
    publisher: { "@type": "Organization", name: "SaferU", url: CANONICAL_ORIGIN },
  }
}

export function breadcrumbJsonLd(items: BreadcrumbItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      item: absoluteCanonical(item.path),
    })),
  }
}

export function collectionPageJsonLd(opts: {
  name: string
  description: string
  path: string
}) {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: opts.name,
    description: truncateMeta(opts.description, 300),
    url: absoluteCanonical(opts.path),
    isPartOf: { "@type": "WebSite", name: "SaferU", url: CANONICAL_ORIGIN },
  }
}

export function articlePackJsonLd(opts: {
  title: string
  description: string
  path: string
  imageUrl?: string | null
  categoryName?: string
}) {
  const image = opts.imageUrl?.trim()
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: stripTitleNoise(opts.title),
    description: truncateMeta(opts.description, 300),
    url: absoluteCanonical(opts.path),
    about: opts.categoryName
      ? { "@type": "Thing", name: opts.categoryName }
      : undefined,
    primaryImageOfPage: image
      ? {
          "@type": "ImageObject",
          contentUrl: image.startsWith("http") ? image : absoluteCanonical(image),
          description: buildGraphicAlt({ articleTitle: opts.title }),
        }
      : undefined,
  }
}

export function imageObjectJsonLd(opts: {
  url: string
  name: string
  description: string
  path: string
}) {
  return {
    "@context": "https://schema.org",
    "@type": "ImageObject",
    contentUrl: opts.url.startsWith("http") ? opts.url : absoluteCanonical(opts.url),
    name: stripTitleNoise(opts.name),
    description: truncateMeta(opts.description, 200),
    url: absoluteCanonical(opts.path),
  }
}

export function softwareApplicationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "SaferU Press Center",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    url: absoluteCanonical("/pricing"),
    description:
      "Press Center helps public safety agencies draft press releases, community requests, event posts, and branded safety graphics.",
    offers: {
      "@type": "Offer",
      price: "99.00",
      priceCurrency: "USD",
      category: "subscription",
      url: absoluteCanonical("/pricing"),
    },
    provider: {
      "@type": "Organization",
      name: "SaferU",
      url: CANONICAL_ORIGIN,
    },
  }
}
