import type { Metadata } from "next"
import { unstable_noStore as noStore } from "next/cache"
import { getCategoryById, getFlatCategoryArticleEntries } from "@/lib/content-merged"
import { ensureContentLoaded } from "@/lib/ensure-content-loaded"
import { WhatsNewClient } from "./whats-new-client"
import { buildPageMetadata } from "@/lib/seo"

export const dynamic = "force-dynamic"

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title: "What's New — Seasonal Safety Graphics | SaferU",
    description:
      "See SaferU’s latest seasonal public safety graphics and captions. Sign in with a free account to open member What's New packs.",
    path: "/whats-new",
    kind: "whats-new",
  })
}

export default async function WhatsNewPage() {
  noStore()
  await ensureContentLoaded()

  const category = getCategoryById("whats-new")
  const articles = getFlatCategoryArticleEntries("whats-new").map((entry) => entry.article)

  if (!category) {
    return null
  }

  return (
    <WhatsNewClient
      categoryTitle={category.title}
      categoryDescription={category.description}
      articles={articles}
    />
  )
}
