/**
 * Permanent redirects for Content Library hierarchy reorganization.
 * Old nested/flat paths → approved destinations. What's New excluded.
 */
import { HIERARCHY_PLAN } from "@/lib/content-hierarchy-plan"

/** Old subcategory id → new subcategory id within a category */
const SUB_RENAMES: Record<string, Record<string, string>> = {
  "crime-prevention": {
    vehicle: "vehicle-security",
    scams: "scams-fraud",
    home: "home-security",
    traffic: "traffic-safety",
    cyber: "cyber-safety",
    other: "personal-property-safety",
  },
  "fire-prevention": {
    // Base-library + prior Preview hierarchy landings → final six subcats
    "home-fire": "heating",
    "home-fire-safety": "heating",
    "escape-planning": "preparedness",
    "fire-protection-escape": "preparedness",
    "cooking-kitchen-safety": "cooking",
    "lithium-ion-battery-safety": "lithium-ion-batteries",
    "awareness-education": "other",
    "fire-service-recruitment": "other",
  },
  "community-awareness": {
    "child-safety": "child-school-safety",
    "neighborhood-watch": "neighborhood-community",
  },
  "natural-disaster": {
    earthquake: "earthquakes-landslides",
    wildfire: "wildfires",
  },
}

/** Article → destination subcategory (for weather flat→nested and cross-sub moves) */
function articleDestMap(): Map<string, { categoryId: string; subcategoryId: string }> {
  const map = new Map<string, { categoryId: string; subcategoryId: string }>()
  for (const cat of HIERARCHY_PLAN) {
    for (const sub of cat.subcategories) {
      for (const id of sub.articles) {
        map.set(id, { categoryId: cat.categoryId, subcategoryId: sub.id })
      }
    }
  }
  return map
}

const ARTICLE_DEST = articleDestMap()

/** Legacy typo article slugs → correct ids */
const ARTICLE_SLUG_ALIASES: Record<string, string> = {
  "pm-rotine": "9pm-routine",
  "ato-theft": "auto-theft",
  "cyber-secrity": "cyber-security",
  "cyber-secrity-kids": "cyber-security-kids",
  "frad-awareness": "fraud-awareness",
  "fraud-awarness": "fraud-awareness",
  "brn-awareness-week": "burn-awareness-week",
  "burn-awareness-week-feb-1": "burn-awareness-week",
  "camps-fire-tips": "campus-fire-tips",
  "fire-extingisher-safety": "fire-extinguisher-safety",
  "lithim-ion-battery-flying": "lithium-ion-battery-flying",
  "lithim-ion-battery-general": "lithium-ion-battery-general",
  "lithim-ion-battery-recreational": "lithium-ion-battery-recreational",
  "lithim-ion-battery-vehicle": "lithium-ion-battery-vehicle",
  "otlet-extension-cords": "outlet-extension-cords",
  "recriting-volnteers": "recruiting-volunteers",
  "air-qality-safety": "air-quality-safety",
  "droght-safety": "drought-safety",
  "hrricane-aftermath": "hurricane-aftermath",
  "hrricane-preparedness": "hurricane-preparedness",
  "thnderstorm-preparedness": "thunderstorm-preparedness",
  "new-page-1": "volcano-safety",
  "emailphishing-scams": "email-phishing-scams",
  "lostfound-animals": "lost-found-animals",
  "vacation-safety-tips-1": "vacation-safety-tips",
  "vacation-safety": "vacation-safety-tips",
  "catalytic-converter-theft": "catalytic-converter",
  "vehicle-theft-prevention": "auto-theft",
  "wild-fire": "wildfire-safety",
}

/** Empty unpublished articles: send legacy Squarespace URLs to the subcategory, not a blank article. */
const EMPTY_UNPUBLISHED_ROOT = new Set([
  "fraud-awareness",
  "distracted-driving",
  "general-theft",
  "burn-awareness-week",
])

function articleTargetPath(articleId: string): string | null {
  const dest = ARTICLE_DEST.get(articleId)
  if (!dest) return null
  if (EMPTY_UNPUBLISHED_ROOT.has(articleId)) {
    return `/${dest.categoryId}/${dest.subcategoryId}`
  }
  return `/${dest.categoryId}/${dest.subcategoryId}/${articleId}`
}

function resolveContentRedirectOnce(pathname: string): string | null {
  const path = pathname.replace(/\/$/, "") || "/"
  if (path.startsWith("/whats-new")) return null
  if (path.startsWith("/pio-tool") || path.startsWith("/admin") || path.startsWith("/api")) {
    return null
  }

  const parts = path.split("/").filter(Boolean)
  if (parts.length === 0) return null

  // Root-level Squarespace article slugs: /9pm-routine → nested CMS path
  if (parts.length === 1) {
    const slug = ARTICLE_SLUG_ALIASES[parts[0]] || parts[0]
    const target = articleTargetPath(slug)
    if (target && target !== path) return target
    return null
  }

  const categoryId = parts[0]
  if (
    ![
      "crime-prevention",
      "fire-prevention",
      "weather-preparedness",
      "natural-disaster",
      "community-awareness",
    ].includes(categoryId)
  ) {
    return null
  }

  // /category
  if (parts.length === 1) return null

  // /category/slug  (flat weather article OR subcategory)
  if (parts.length === 2) {
    const slug = ARTICLE_SLUG_ALIASES[parts[1]] || parts[1]

    // Weather flat article → nested
    if (categoryId === "weather-preparedness") {
      const dest = ARTICLE_DEST.get(slug)
      if (dest) {
        const target = `/${dest.categoryId}/${dest.subcategoryId}/${slug}`
        return target === path ? null : target
      }
    }

    // Old subcategory landing → renamed subcategory
    const renamed = SUB_RENAMES[categoryId]?.[slug]
    if (renamed) {
      const target = `/${categoryId}/${renamed}`
      return target === path ? null : target
    }

    return null
  }

  // /category/sub/article
  if (parts.length === 3) {
    let sub = parts[1]
    const article = ARTICLE_SLUG_ALIASES[parts[2]] || parts[2]

    const renamedSub = SUB_RENAMES[categoryId]?.[sub]
    if (renamedSub) sub = renamedSub

    const dest = ARTICLE_DEST.get(article)
    if (dest && dest.categoryId === categoryId) {
      sub = dest.subcategoryId
    }

    // Empty unpublished drafts redirect to the subcategory landing, not a blank article.
    if (EMPTY_UNPUBLISHED_ROOT.has(article)) {
      const target = `/${categoryId}/${sub}`
      return target === path ? null : target
    }

    const target = `/${categoryId}/${sub}/${article}`
    return target === path ? null : target
  }

  return null
}

/**
 * Resolve a permanent redirect target for a Content Library pathname, or null.
 * Follows at most one hop and refuses loops.
 */
export function resolveContentRedirect(pathname: string): string | null {
  const first = resolveContentRedirectOnce(pathname)
  if (!first) return null
  const second = resolveContentRedirectOnce(first)
  if (!second) return first
  if (second === pathname.replace(/\/$/, "") || second === first) return first
  // Prefer the final destination (max 2 hops); never redirect back to source
  return second === pathname.replace(/\/$/, "") ? null : second
}

/** Build full redirect list for next.config (optional static export). */
export function listContentRedirects(): Array<{ source: string; destination: string; permanent: boolean }> {
  const out: Array<{ source: string; destination: string; permanent: boolean }> = []
  const seen = new Set<string>()

  function add(source: string, destination: string) {
    if (source === destination) return
    if (seen.has(source)) return
    seen.add(source)
    out.push({ source, destination, permanent: true })
  }

  for (const [articleId, dest] of ARTICLE_DEST) {
    const target = articleTargetPath(articleId)
    if (target) add(`/${articleId}`, target)
    for (const [typo, canon] of Object.entries(ARTICLE_SLUG_ALIASES)) {
      if (canon === articleId) {
        const t = articleTargetPath(canon)
        if (t) add(`/${typo}`, t)
      }
    }
    void dest
  }

  for (const [cat, map] of Object.entries(SUB_RENAMES)) {
    for (const [from, to] of Object.entries(map)) {
      add(`/${cat}/${from}`, `/${cat}/${to}`)
    }
  }

  for (const [articleId, dest] of ARTICLE_DEST) {
    // Weather flat
    if (dest.categoryId === "weather-preparedness") {
      add(`/${dest.categoryId}/${articleId}`, `/${dest.categoryId}/${dest.subcategoryId}/${articleId}`)
      for (const [typo, canon] of Object.entries(ARTICLE_SLUG_ALIASES)) {
        if (canon === articleId) {
          add(`/${dest.categoryId}/${typo}`, `/${dest.categoryId}/${dest.subcategoryId}/${canon}`)
        }
      }
    }

    // Old sub paths for renamed subs
    const renames = SUB_RENAMES[dest.categoryId] || {}
    for (const [oldSub, newSub] of Object.entries(renames)) {
      if (newSub === dest.subcategoryId) {
        add(
          `/${dest.categoryId}/${oldSub}/${articleId}`,
          `/${dest.categoryId}/${dest.subcategoryId}/${articleId}`
        )
      }
    }

    // Typo article under correct new sub
    for (const [typo, canon] of Object.entries(ARTICLE_SLUG_ALIASES)) {
      if (canon === articleId) {
        add(
          `/${dest.categoryId}/${dest.subcategoryId}/${typo}`,
          `/${dest.categoryId}/${dest.subcategoryId}/${canon}`
        )
      }
    }
  }

  // Distressed hand signals old traffic path
  add(
    "/crime-prevention/traffic/distressed-hand-signals",
    "/crime-prevention/personal-property-safety/distressed-hand-signals"
  )
  add(
    "/crime-prevention/traffic-safety/distressed-hand-signals",
    "/crime-prevention/personal-property-safety/distressed-hand-signals"
  )

  return out
}
