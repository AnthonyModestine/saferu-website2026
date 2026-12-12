/**
 * Content Library search helpers — captions, synonyms, and closest-topic suggestions.
 */

import type { Category } from "@/lib/data/content-library"

export type LibrarySearchResult = {
  categoryId: string
  categoryTitle: string
  subcategoryTitle: string
  articleTitle: string
  articleDescription: string
  postCount: number
  href: string
  membersOnly: boolean
  score: number
}

const HREF_MAP: Record<string, string> = {
  "crime-prevention": "/crime-prevention",
  "fire-prevention": "/fire-prevention",
  "whats-new": "/whats-new",
  "weather-preparedness": "/weather-preparedness",
  "natural-disaster": "/natural-disaster",
  "community-awareness": "/community-awareness",
}

/** Expand common public-safety search phrases to related terms. */
const SYNONYMS: Record<string, string[]> = {
  "smoke alarm": ["smoke detector", "smoke alarms", "fire prevention", "home fire", "test alarm"],
  "smoke detector": ["smoke alarm", "smoke alarms", "fire prevention", "home fire"],
  "carbon monoxide": ["co alarm", "co detector", "poisoning", "furnace"],
  scam: ["fraud", "phishing", "identity theft", "cyber"],
  scams: ["fraud", "phishing", "identity theft", "cyber"],
  hurricane: ["tropical storm", "storm surge", "evacuate", "severe weather"],
  heat: ["heat advisory", "extreme heat", "hot car", "heat safety"],
  flood: ["flash flood", "high water", "flooding", "natural disaster"],
  theft: ["burglary", "break-in", "stolen", "crime prevention"],
  "vehicle theft": ["car theft", "auto theft", "break-in", "catalytic"],
  fire: ["fire prevention", "smoke alarm", "escape plan", "home fire"],
  weather: ["severe weather", "storm", "wind", "preparedness"],
  disaster: ["natural disaster", "emergency", "evacuate", "preparedness"],
}

function buildArticleHref(categoryId: string, subcategoryId: string, articleId: string): string {
  const base = HREF_MAP[categoryId] || `/${categoryId}`
  if (categoryId === "whats-new") return `${base}/${articleId}`
  return `${base}/${subcategoryId}/${articleId}`
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim()
}

function expandQueryTerms(query: string): string[] {
  const q = normalize(query)
  const terms = new Set<string>([q])
  for (const token of q.split(" ")) {
    if (token.length >= 3) terms.add(token)
  }
  for (const [key, values] of Object.entries(SYNONYMS)) {
    if (q.includes(key) || key.includes(q)) {
      terms.add(key)
      for (const value of values) terms.add(value)
    }
  }
  return [...terms]
}

function scoreHaystack(haystack: string, terms: string[]): number {
  let score = 0
  for (const term of terms) {
    if (!term) continue
    if (haystack.includes(term)) {
      score += term.includes(" ") ? 6 : 3
      continue
    }
    // Soft match on individual words for multi-word terms
    const parts = term.split(" ").filter((p) => p.length >= 3)
    if (parts.length > 1 && parts.every((p) => haystack.includes(p))) {
      score += 4
    }
  }
  return score
}

export function searchContentLibrary(
  categories: Category[],
  query: string
): LibrarySearchResult[] {
  const q = normalize(query)
  if (q.length < 2) return []
  const terms = expandQueryTerms(q)
  const matches: LibrarySearchResult[] = []

  for (const category of categories) {
    for (const sub of category.subcategories) {
      if (sub.articles.length === 0) {
        const sectionHaystack = normalize(
          `${sub.title} ${sub.description} ${category.title} ${category.description}`
        )
        const sectionScore = scoreHaystack(sectionHaystack, terms)
        if (sectionScore > 0) {
          matches.push({
            categoryId: category.id,
            categoryTitle: category.title,
            subcategoryTitle: sub.title,
            articleTitle: sub.title,
            articleDescription: sub.description || category.description,
            postCount: 0,
            href: HREF_MAP[category.id] || `/${category.id}`,
            membersOnly: category.id === "whats-new",
            score: sectionScore,
          })
        }
        continue
      }
      for (const article of sub.articles) {
        const captionBlob = article.posts
          .map((post) =>
            [
              post.title,
              post.message,
              post.captions?.facebook,
              post.captions?.instagram,
              post.captions?.twitter,
            ]
              .filter(Boolean)
              .join(" ")
          )
          .join(" ")
        const haystack = normalize(
          `${article.title} ${article.description} ${sub.title} ${sub.description} ${category.title} ${category.description} ${captionBlob}`
        )
        const score = scoreHaystack(haystack, terms)
        if (score <= 0) continue
        matches.push({
          categoryId: category.id,
          categoryTitle: category.title,
          subcategoryTitle: sub.title,
          articleTitle: article.title,
          articleDescription: article.description,
          postCount: article.posts.length,
          href: buildArticleHref(category.id, sub.id, article.id),
          membersOnly: category.id === "whats-new",
          score,
        })
      }
    }
  }

  return matches.sort((a, b) => b.score - a.score || a.articleTitle.localeCompare(b.articleTitle))
}

export type TopicSuggestion = {
  title: string
  href: string
  blurb: string
}

/** Closest categories / sections when an article search returns nothing. */
export function suggestClosestTopics(
  categories: Category[],
  query: string,
  limit = 4
): TopicSuggestion[] {
  const terms = expandQueryTerms(query)
  const scored = categories
    .map((category) => {
      const haystack = normalize(
        `${category.title} ${category.description} ${category.subcategories
          .map((s) => `${s.title} ${s.description}`)
          .join(" ")}`
      )
      return {
        title: category.title,
        href: HREF_MAP[category.id] || `/${category.id}`,
        blurb: category.description,
        score: scoreHaystack(haystack, terms),
      }
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)

  if (scored.length > 0) {
    return scored.slice(0, limit).map(({ title, href, blurb }) => ({ title, href, blurb }))
  }

  // Fallback: always offer the main free categories
  return categories
    .filter((c) => c.id !== "whats-new")
    .slice(0, limit)
    .map((category) => ({
      title: category.title,
      href: HREF_MAP[category.id] || `/${category.id}`,
      blurb: category.description,
    }))
}
