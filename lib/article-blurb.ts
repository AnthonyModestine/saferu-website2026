/** One short sentence for a What's New card. The rest of a long description stays off the card. */
export function shortArticleBlurb(text: string, max = 140): string {
  const clean = text.replace(/\s+/g, " ").trim()
  if (!clean) return ""
  const sentence = clean.split(/(?<=[.!?])\s+/)[0] || clean
  if (sentence.length <= max) return sentence
  const clipped = sentence.slice(0, max).replace(/\s+\S*$/, "").replace(/[,:;–—-]+$/, "").trim()
  const base = clipped.length >= 40 ? clipped : sentence.slice(0, max).trim()
  return /[.!?]$/.test(base) ? base : `${base}.`
}
