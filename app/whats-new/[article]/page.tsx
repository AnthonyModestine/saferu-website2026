import type { Metadata } from "next"
import { ArticleDetailPage } from "@/components/article-detail-page"
import { MemberOnlyGate } from "@/components/member-only-gate"
import { getCategoryById, findArticleInCategory } from "@/lib/content-merged"
import { ensureContentLoaded } from "@/lib/ensure-content-loaded"
import { notFound } from "next/navigation"
import { unstable_noStore as noStore } from "next/cache"
import { buildPageMetadata } from "@/lib/seo"

export const dynamic = "force-dynamic"

interface Props {
  params: Promise<{ article: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await ensureContentLoaded()
  const { article: articleId } = await params
  const found = findArticleInCategory("whats-new", articleId)
  // Member-gated: always noindex; keep useful title for signed-in browsers.
  return buildPageMetadata({
    title: found ? `${found.article.title} - What's New - SaferU` : "What's New - SaferU",
    description: found?.article.description || "Latest safety content and updates for SaferU members.",
    path: `/whats-new/${articleId}`,
    kind: "private",
    noindex: true,
  })
}

export default async function WhatsNewArticlePage({ params }: Props) {
  noStore()
  await ensureContentLoaded()
  const { article: articleId } = await params
  const category = getCategoryById("whats-new")
  const found = findArticleInCategory("whats-new", articleId)

  if (!category || !found) {
    notFound()
  }

  return (
    <MemberOnlyGate
      returnUrl={`/whats-new/${articleId}`}
      title="Members only"
      description="Sign in with your free SaferU account to view this week's seasonal graphics and captions."
    >
      <ArticleDetailPage
        category={category}
        subcategory={found.subcategory}
        article={found.article}
        iconColor="text-[#f2b233]"
        isWhatsNew
      />
    </MemberOnlyGate>
  )
}
