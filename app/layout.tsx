import React from "react"
import type { Metadata } from 'next'
import { GeistSans } from 'geist/font/sans'
import { GeistMono } from 'geist/font/mono'
import { Analytics } from '@vercel/analytics/next'
import { TrackPageView } from "@/components/track-page-view"
import { MemberFeedbackPrompt } from "@/components/member-feedback-prompt"
import { loadCmsAdditions } from "@/lib/cms-additions-persist"
import { loadContentMeta } from "@/lib/content-meta-persist"
import { loadVisibility } from "@/lib/content-visibility-persist"
import {
  CANONICAL_ORIGIN,
  buildPageMetadata,
  marketingDefaults,
  shouldNoIndexRequest,
} from "@/lib/seo"
import './globals.css'

const { DEFAULT_TITLE, DEFAULT_DESCRIPTION } = marketingDefaults()

export async function generateMetadata(): Promise<Metadata> {
  const noindex = await shouldNoIndexRequest()
  // Root provides defaults only — do NOT set a sitewide homepage canonical.
  // Indexable pages set self-referencing canonicals via buildPageMetadata / page metadata.
  const base = await buildPageMetadata({
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    path: "/",
    kind: "home",
    noindex,
  })
  // Drop root canonical so child pages are not forced to inherit homepage.
  // Homepage sets its own canonical in app/page.tsx.
  const { alternates: _a, ...rest } = base
  return {
    metadataBase: new URL(CANONICAL_ORIGIN),
    ...rest,
    alternates: undefined,
    // Child routes that omit metadata still need robots on preview hosts
    robots: noindex
      ? { index: false, follow: false, googleBot: { index: false, follow: false } }
      : rest.robots,
  }
}

export const dynamic = "force-dynamic"

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  await Promise.all([loadCmsAdditions(), loadContentMeta(), loadVisibility()])
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className={`font-sans antialiased`}>
        <TrackPageView />
        {children}
        <MemberFeedbackPrompt />
        <Analytics />
      </body>
    </html>
  )
}
