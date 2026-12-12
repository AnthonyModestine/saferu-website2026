import type { Metadata } from "next"
import { Header } from "@/components/header"
import { Hero } from "@/components/hero"
import {
  TrustedBy,
  CoreOutcomes,
  PressCenterPreview,
  AgencyFeedback,
  AiPostGeneratorSection,
  ContentLibrarySection,
  Mission,
} from "@/components/home-sections"
import { Footer } from "@/components/footer"
import { SeoJsonLd } from "@/components/seo-json-ld"
import {
  buildPageMetadata,
  marketingDefaults,
  organizationJsonLd,
  websiteJsonLd,
} from "@/lib/seo"

const { DEFAULT_TITLE, DEFAULT_DESCRIPTION } = marketingDefaults()

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    path: "/",
    kind: "home",
  })
}

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col">
      <SeoJsonLd data={[organizationJsonLd(), websiteJsonLd()]} />
      <Header />
      <main className="flex-1">
        <Hero />
        <TrustedBy />
        <CoreOutcomes />
        <ContentLibrarySection />
        <PressCenterPreview />
        <AgencyFeedback />
        <AiPostGeneratorSection />
        <Mission />
      </main>
      <Footer />
    </div>
  )
}
