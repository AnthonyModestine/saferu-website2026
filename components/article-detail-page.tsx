"use client"

import { useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { track } from "@/lib/track"
import { copyTextToClipboard } from "@/lib/copy-to-clipboard"
import { downloadMediaFile } from "@/lib/download-image"
import { isVideoMediaUrl } from "@/lib/media-url"
import { getPostMessage } from "@/lib/post-message"
import { Header } from "@/components/header"
import { Footer } from "@/components/footer"
import { Button } from "@/components/ui/button"
import { ChevronRight, ArrowLeft, Download, ShieldCheck, Flame, Star, CloudLightning, AlertTriangle, Users, Shield } from "lucide-react"
import { PostMessageBlock } from "@/components/post-message-block"
import { PostMediaPreview, PostMediaPlaceholder } from "@/components/post-media-preview"
import { PostMediaLightbox } from "@/components/post-media-lightbox"
import { ContentLibraryEmpty } from "@/components/content-library-empty"
import type { Article, Subcategory, Category } from "@/lib/data/content-library"
import { isFlatCategory, getCategoryPublicPath } from "@/lib/category-layout"
import { getCategoryAccent } from "@/lib/category-accents"
import { buildGraphicAlt, type RelatedLink } from "@/lib/seo-shared"
import { shortArticleBlurb } from "@/lib/article-blurb"
import type { LucideIcon } from "lucide-react"

const categoryIconMap: Record<string, LucideIcon> = {
  "crime-prevention": ShieldCheck,
  "fire-prevention": Flame,
  "whats-new": Star,
  "weather-preparedness": CloudLightning,
  "natural-disaster": AlertTriangle,
  "community-awareness": Users,
}

interface ArticleDetailPageProps {
  category: Category
  subcategory: Subcategory
  article: Article
  iconColor: string
  /** When true (What's New), breadcrumb and back link skip subcategory and go to /whats-new */
  isWhatsNew?: boolean
  /** When true, breadcrumb and back link skip subcategory (flat category layout) */
  flatArticles?: boolean
  /** Sibling / related published articles (SEO internal links; optional) */
  relatedLinks?: RelatedLink[]
}

const platforms = [
  {
    label: "Facebook",
    href: "https://www.facebook.com",
    bgColor: "bg-[#1877F2]",
    icon: (
      <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current">
        <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
      </svg>
    ),
  },
  {
    label: "Instagram",
    href: "https://www.instagram.com",
    bgColor: "bg-gradient-to-br from-[#833AB4] via-[#FD1D1D] to-[#FCAF45]",
    icon: (
      <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current">
        <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z" />
      </svg>
    ),
  },
  {
    label: "X",
    href: "https://www.x.com",
    bgColor: "bg-black",
    icon: (
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current">
        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
      </svg>
    ),
  },
  {
    label: "Neighbors",
    href: "https://publicsafety.ring.com",
    bgColor: "bg-[#00B4D8]",
    icon: (
      <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current">
        <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z" />
      </svg>
    ),
  },
]

export function ArticleDetailPage({ 
  category, 
  subcategory, 
  article, 
  isWhatsNew = false,
  flatArticles = false,
  relatedLinks = [],
}: ArticleDetailPageProps) {
  const pathname = usePathname()
  const CategoryIcon = categoryIconMap[category.id] || Shield
  const accent = getCategoryAccent(category.id)
  const skipSubcategoryNav = isWhatsNew || flatArticles || isFlatCategory(category.id)
  const categoryHomeHref = isWhatsNew ? "/whats-new" : getCategoryPublicPath(category.id)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [copyErrorId, setCopyErrorId] = useState<string | null>(null)
  const [downloadingPostId, setDownloadingPostId] = useState<string | null>(null)
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null)

  const posts = article.posts

  const copyToClipboard = async (text: string, id: string, postTitle?: string) => {
    setCopyErrorId(null)
    if (!text.trim()) {
      setCopyErrorId(id)
      setTimeout(() => setCopyErrorId(null), 2500)
      return
    }
    const ok = await copyTextToClipboard(text)
    if (!ok) {
      setCopyErrorId(id)
      setTimeout(() => setCopyErrorId(null), 2500)
      return
    }
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 2000)
    track("copy", { path: pathname ?? undefined, postId: id, postTitle })
  }

  const backHref = skipSubcategoryNav ? categoryHomeHref : `/${category.id}/${subcategory.id}`
  const backLabel = skipSubcategoryNav ? category.title : subcategory.title

  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="flex-1 bg-[#F0F4F8]">
        {/* Header matches topic (ArticlesPage) chrome */}
        <section className="border-b border-[#E2E8F5] bg-white py-8 sm:py-10">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <nav className="mb-5 flex flex-wrap items-center gap-2 text-sm text-[#5c6b85]" aria-label="Breadcrumb">
              <Link href="/templates" className="transition-colors hover:text-[#1A365D]">
                Content Library
              </Link>
              <ChevronRight className="h-4 w-4" />
              <Link href={categoryHomeHref} className="transition-colors hover:text-[#1A365D]">
                {category.title}
              </Link>
              {!skipSubcategoryNav && (
                <>
                  <ChevronRight className="h-4 w-4" />
                  <Link
                    href={`/${category.id}/${subcategory.id}`}
                    className="transition-colors hover:text-[#1A365D]"
                  >
                    {subcategory.title}
                  </Link>
                </>
              )}
              <ChevronRight className="h-4 w-4" />
              <span className="font-medium text-[#1A365D]">{article.title}</span>
            </nav>

            <div className="flex items-center gap-4">
              <div
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl"
                style={{ backgroundColor: accent }}
              >
                <CategoryIcon className="h-7 w-7 text-white" />
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-[#1A365D] sm:text-3xl">
                  {article.title}
                </h1>
                <p className="mt-1 max-w-2xl text-[#42536e]">
                  {isWhatsNew ? shortArticleBlurb(article.description) : article.description}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Posts — same section rhythm as topic article list */}
        <section className="py-10 sm:py-12">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mb-6 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-[#1A365D]">Ready-to-share posts</h2>
                <p className="mt-0.5 text-sm text-[#5c6b85]">
                  {posts.length} {posts.length === 1 ? "post" : "posts"} with graphics and captions
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                asChild
                className="text-[#5c6b85] hover:text-[#1A365D]"
              >
                <Link href={backHref}>
                  <ArrowLeft className="mr-2 h-4 w-4" />
                  Back to {backLabel}
                </Link>
              </Button>
            </div>

            {posts.length === 0 ? (
              <ContentLibraryEmpty
                title="Check back soon"
                description="Ready-to-share graphics for this article are being prepared. Please check back later."
                actionHref={backHref}
                actionLabel={`Back to ${backLabel}`}
              />
            ) : (
              <div className="mx-auto grid max-w-5xl gap-5 sm:grid-cols-2">
                {posts.map((post) => {
                  const message = getPostMessage(post)
                  const imageSrc = post.image ?? null
                  const isVideo = isVideoMediaUrl(imageSrc)
                  const graphicAlt = buildGraphicAlt({
                    postTitle: post.title,
                    articleTitle: article.title,
                    categoryTitle: category.title,
                  })

                  return (
                    <article
                      key={post.id}
                      className="group flex h-full flex-col overflow-hidden rounded-2xl border border-[#E2E8F5] bg-white shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
                    >
                      {/* Original 16:9 slot — object-contain so graphics fit without cropping */}
                      <div className="relative aspect-video overflow-hidden bg-[#F0F4F8]">
                        {imageSrc ? (
                          isVideo ? (
                            <PostMediaPreview src={imageSrc} alt={graphicAlt} cover={false} />
                          ) : (
                            <button
                              type="button"
                              className="absolute inset-0 h-full w-full cursor-zoom-in focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1470AF] focus-visible:ring-offset-2"
                              onClick={() =>
                                setLightbox({ src: imageSrc, alt: graphicAlt })
                              }
                              aria-label="View larger graphic"
                            >
                              <PostMediaPreview
                                src={imageSrc}
                                alt={graphicAlt}
                                cover={false}
                              />
                            </button>
                          )
                        ) : null}
                        <PostMediaPlaceholder
                          label="No graphic"
                          className={imageSrc ? "hidden" : undefined}
                        />
                        {imageSrc ? (
                          <button
                            type="button"
                            disabled={downloadingPostId === post.id}
                            onClick={async () => {
                              setDownloadingPostId(post.id)
                              try {
                                await downloadMediaFile(
                                  imageSrc,
                                  (post.title || post.id || "safety-graphic")
                                    .toLowerCase()
                                    .replace(/\s+/g, "-")
                                )
                                track("download", {
                                  path: pathname ?? undefined,
                                  name: post.title || post.id,
                                  postId: post.id,
                                  postTitle: post.title || post.id,
                                })
                              } catch {
                                window.alert(
                                  isVideo
                                    ? "Could not download this video. Try again in a moment."
                                    : "Could not download this image. Try again in a moment."
                                )
                              } finally {
                                setDownloadingPostId(null)
                              }
                            }}
                            className="absolute right-3 top-3 z-10 flex items-center gap-1.5 rounded-lg bg-white/95 px-3 py-2 text-sm font-medium text-[#1a365d] shadow-lg backdrop-blur-sm transition-colors hover:bg-white disabled:opacity-70"
                          >
                            <Download className="h-4 w-4" />
                            {downloadingPostId === post.id
                              ? "Downloading…"
                              : isVideo
                                ? "Download video"
                                : "Download"}
                          </button>
                        ) : null}
                      </div>

                      <div className="flex flex-1 flex-col p-5">
                        <PostMessageBlock
                          postId={post.id}
                          postTitle={post.title || article.title || "Safety graphic"}
                          message={message}
                          copiedId={copiedId}
                          copyErrorId={copyErrorId}
                          onCopy={copyToClipboard}
                        />

                        <div className="mt-auto space-y-2">
                          <p className="text-xs leading-relaxed text-[#5c6b85]">
                            Copies the caption, then opens the platform so you can paste and post.
                          </p>
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                            {platforms.map((platform) => (
                              <button
                                key={platform.label}
                                type="button"
                                onClick={() => {
                                  void (async () => {
                                    await copyToClipboard(
                                      message,
                                      `${post.id}-${platform.label}`,
                                      post.title
                                    )
                                    window.open(platform.href, "_blank", "noopener,noreferrer")
                                  })()
                                }}
                                className={`flex items-center justify-center gap-1.5 rounded-lg px-1.5 py-2 text-[11px] font-medium leading-tight text-white transition-opacity hover:opacity-80 sm:text-xs ${platform.bgColor}`}
                                aria-label={`Copy caption and open ${platform.label}`}
                                title="Copies the caption, then opens the platform so you can paste"
                              >
                                {platform.icon}
                                <span className="hidden sm:inline">Copy &amp; open {platform.label}</span>
                                <span className="sm:hidden">{platform.label}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}

            {relatedLinks.length > 0 ? (
              <div className="mx-auto mt-10 max-w-5xl">
                <h2 className="text-lg font-bold text-[#1A365D]">Related topics</h2>
                <p className="mt-1 text-sm text-[#42536e]">
                  More ready-to-share graphics in {backLabel}.
                </p>
                <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                  {relatedLinks.map((link) => (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        className="flex items-center justify-between rounded-xl border border-[#E2E8F5] bg-white px-4 py-3 text-sm font-medium text-[#1A365D] transition-colors hover:border-[#1470AF]/40 hover:bg-[#F8FAFC]"
                      >
                        <span>{link.title}</span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-[#5c6b85]" />
                      </Link>
                    </li>
                  ))}
                </ul>
                <p className="mt-4 text-sm text-[#5c6b85]">
                  Need a branded graphic or press release?{" "}
                  <Link href="/pricing" className="font-medium text-[#1470AF] underline-offset-2 hover:underline">
                    See Press Center pricing
                  </Link>
                  .
                </p>
              </div>
            ) : null}

            <div className="mx-auto mt-10 flex max-w-5xl flex-col items-start justify-between gap-4 rounded-2xl border border-[#E2E8F5] bg-white p-6 sm:flex-row sm:items-center">
              <div>
                <h2 className="font-bold text-[#1A365D]">Explore more {backLabel} content</h2>
                <p className="mt-1 text-sm text-[#42536e]">
                  Find additional graphics and captions ready for your agency to review and share.
                </p>
              </div>
              <Button asChild className="shrink-0 bg-[#1A365D] text-white hover:bg-[#1A365D]/90">
                <Link href={backHref}>
                  Browse related content
                  <ChevronRight className="ml-2 h-4 w-4" />
                </Link>
              </Button>
            </div>
          </div>
        </section>
      </main>
      <Footer />
      {lightbox ? (
        <PostMediaLightbox
          src={lightbox.src}
          alt={lightbox.alt}
          open={!!lightbox}
          onClose={() => setLightbox(null)}
        />
      ) : null}
    </div>
  )
}
