/**
 * In-memory content meta (order + overrides). Loaded from DB/file on the server.
 */

export type ImageOverrides = Record<string, Record<string, Record<string, Record<string, string>>>>
export type MessageOverrides = ImageOverrides

export type CategoryLayoutMode = "flat" | "nested"

/** Optional SEO title/description overrides (admin-ready; deterministic templates fill gaps). */
export type SeoOverrideFields = { title?: string; description?: string }

/**
 * seoOverrides[categoryId]._category
 * seoOverrides[categoryId][subId]._sub
 * seoOverrides[categoryId][subId][articleId]
 */
export type SeoOverrides = Record<
  string,
  {
    _category?: SeoOverrideFields
    [subId: string]:
      | SeoOverrideFields
      | ({ _sub?: SeoOverrideFields } & Record<string, SeoOverrideFields | undefined>)
      | undefined
  }
>

export interface ContentMeta {
  subcategoryOrder: Record<string, string[]>
  articleOrder: Record<string, Record<string, string[]>>
  postOrder: Record<string, Record<string, Record<string, string[]>>>
  imageOverrides: ImageOverrides
  messageOverrides: MessageOverrides
  /** Per-category: flat = articles on category page; nested = subcategories required */
  categoryLayout: Record<string, CategoryLayoutMode>
  /** Optional SEO overrides — omit keys to use deterministic templates */
  seoOverrides?: SeoOverrides
}

const EMPTY_META: ContentMeta = {
  subcategoryOrder: {},
  articleOrder: {},
  postOrder: {},
  imageOverrides: {},
  messageOverrides: {},
  categoryLayout: {},
  seoOverrides: {},
}

let meta: ContentMeta = { ...EMPTY_META }

function parseMeta(raw: unknown): ContentMeta {
  if (!raw || typeof raw !== "object") return { ...EMPTY_META }
  const data = raw as Partial<ContentMeta>
  return {
    subcategoryOrder: data.subcategoryOrder ?? {},
    articleOrder: data.articleOrder ?? {},
    postOrder: data.postOrder ?? {},
    imageOverrides: data.imageOverrides ?? {},
    messageOverrides: data.messageOverrides ?? {},
    categoryLayout: data.categoryLayout ?? {},
    seoOverrides: data.seoOverrides ?? {},
  }
}

export function getContentMeta(): ContentMeta {
  return meta
}

export function setContentMeta(next: ContentMeta): void {
  meta = parseMeta(next)
}
