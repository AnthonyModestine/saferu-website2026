import type { Metadata } from "next"
import { Suspense } from "react"
import { Header } from "@/components/header"
import { Pricing } from "@/components/pricing"
import { Footer } from "@/components/footer"
import { SeoJsonLd } from "@/components/seo-json-ld"
import { buildPageMetadata, softwareApplicationJsonLd } from "@/lib/seo"

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title: "Pricing — Free Content Library & Press Center | SaferU",
    description:
      "SaferU pricing: free ready-to-share public safety graphics and captions, plus Press Center at $99/mo for press releases, events, and branded graphics.",
    path: "/pricing",
    kind: "marketing",
  })
}

export default function PricingPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <SeoJsonLd data={softwareApplicationJsonLd()} />
      <Header />
      <main className="flex-1">
        <Suspense fallback={<div className="py-24 text-center text-muted-foreground">Loading pricing…</div>}>
          <Pricing />
        </Suspense>
      </main>
      <Footer />
    </div>
  )
}
