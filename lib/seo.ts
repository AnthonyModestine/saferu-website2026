/**
 * Server SEO helpers — metadata builders + preview noindex detection.
 * Client components must import from `@/lib/seo-shared` only.
 */

import "server-only"
import type { Metadata } from "next"
import { headers } from "next/headers"
import { getContentMeta, type SeoOverrideFields } from "@/lib/content-meta-store"
import {
  CANONICAL_ORIGIN,
  DEFAULT_DESCRIPTION,
  DEFAULT_OG_IMAGE,
  DEFAULT_TITLE,
  absoluteCanonical,
  isPreviewOrVercelAppHost,
  stripTitleNoise,
  truncateMeta,
} from "@/lib/seo-shared"

export * from "@/lib/seo-shared"

export type SeoPageKind =
  | "home"
  | "marketing"
  | "templates"
  | "whats-new"
  | "category"
  | "subcategory"
  | "article"
  | "private"

export type BuildPageMetadataInput = {
  title: string
  description: string
  path: string
  kind?: SeoPageKind
  imageUrl?: string | null
  noindex?: boolean
  type?: "website" | "article"
}

function forceNoIndexEnv(): boolean {
  const v = (process.env.SAFERU_FORCE_NOINDEX || "").trim().toLowerCase()
  return v === "1" || v === "true" || v === "yes"
}

/** True when this deployment must not be indexed (Preview, *.vercel.app, or launch hold). */
export async function shouldNoIndexRequest(): Promise<boolean> {
  if (process.env.VERCEL_ENV === "preview") return true
  if (forceNoIndexEnv()) return true
  try {
    const h = await headers()
    const host = h.get("host") || h.get("x-forwarded-host") || ""
    if (isPreviewOrVercelAppHost(host)) return true
  } catch {
    // headers() unavailable at build — fall through
  }
  if (isPreviewOrVercelAppHost(process.env.VERCEL_URL)) return true
  return false
}

/**
 * Optional admin SEO overrides stored on content meta.
 * Shape: seoOverrides[categoryId]._category /
 *        seoOverrides[categoryId][subId]._sub /
 *        seoOverrides[categoryId][subId][articleId]
 */
export function getSeoOverride(
  categoryId: string,
  subcategoryId?: string | null,
  articleId?: string | null
): SeoOverrideFields | undefined {
  const tree = getContentMeta().seoOverrides
  if (!tree?.[categoryId]) return undefined
  if (articleId && subcategoryId) {
    const bucket = tree[categoryId]?.[subcategoryId]
    if (bucket && typeof bucket === "object" && articleId in bucket) {
      const art = (bucket as Record<string, SeoOverrideFields | undefined>)[articleId]
      if (art && typeof art === "object" && ("title" in art || "description" in art)) {
        return art
      }
    }
  }
  if (subcategoryId && !articleId) {
    const bucket = tree[categoryId]?.[subcategoryId]
    if (bucket && typeof bucket === "object" && "_sub" in bucket) {
      return (bucket as { _sub?: SeoOverrideFields })._sub
    }
  }
  if (!subcategoryId && !articleId) {
    return tree[categoryId]?._category
  }
  return undefined
}

export async function buildPageMetadata(input: BuildPageMetadataInput): Promise<Metadata> {
  const path = !input.path || input.path === "/" ? "/" : input.path.startsWith("/")
    ? input.path.replace(/\/+$/, "") || "/"
    : `/${input.path}`.replace(/\/+$/, "")
  const canonical = absoluteCanonical(path)
  const forceNoIndex = input.noindex === true || (await shouldNoIndexRequest())
  const title = stripTitleNoise(input.title) || DEFAULT_TITLE
  const description = truncateMeta(input.description || DEFAULT_DESCRIPTION)
  const image = input.imageUrl?.trim() || DEFAULT_OG_IMAGE
  const absoluteImage = image.startsWith("http") ? image : absoluteCanonical(image)

  return {
    title,
    description,
    alternates: {
      canonical,
    },
    robots: forceNoIndex
      ? { index: false, follow: false, googleBot: { index: false, follow: false } }
      : { index: true, follow: true },
    openGraph: {
      type: input.type === "article" ? "article" : "website",
      url: canonical,
      title,
      description,
      siteName: "SaferU",
      images: [{ url: absoluteImage, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [absoluteImage],
    },
  }
}

export function marketingDefaults() {
  return { DEFAULT_TITLE, DEFAULT_DESCRIPTION, DEFAULT_OG_IMAGE, CANONICAL_ORIGIN }
}
