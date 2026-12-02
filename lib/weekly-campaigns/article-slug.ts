/** Public What's New path: readable words from the title, no prefix or timestamp. */
export function simpleCampaignArticleSlug(title: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
  const words = (slug || "update").split("-").filter(Boolean)
  const kept: string[] = []
  for (const word of words) {
    const next = kept.length ? `${kept.join("-")}-${word}` : word
    if (next.length > 48 && kept.length) break
    kept.push(word)
    if (next.length >= 48) break
  }
  return kept.join("-") || "update"
}

/** First free slug. A repeat title becomes holiday-cooking-fire-safety-2. */
export function nextSimpleCampaignArticleSlug(
  title: string,
  taken: (id: string) => boolean
): string {
  const base = simpleCampaignArticleSlug(title)
  if (!taken(base)) return base
  for (let n = 2; n <= 50; n++) {
    const id = `${base}-${n}`
    if (!taken(id)) return id
  }
  return `${base}-${Date.now().toString(36)}`
}
