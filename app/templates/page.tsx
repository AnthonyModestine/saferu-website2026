import type { Metadata } from "next"
import { getAllCategories } from "@/lib/content-merged"
import { ensureContentLoaded } from "@/lib/ensure-content-loaded"
import { TemplatesPageClient } from "./templates-client"
import { SeoJsonLd } from "@/components/seo-json-ld"
import {
  breadcrumbJsonLd,
  buildPageMetadata,
  collectionPageJsonLd,
} from "@/lib/seo"

export const dynamic = "force-dynamic"

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title: "Free Public Safety Social Media Graphics | SaferU",
    description:
      "Browse SaferU’s free Content Library — ready-to-share safety graphics and captions for police, fire, EMS, and emergency management agencies.",
    path: "/templates",
    kind: "templates",
  })
}

export default async function TemplatesPage() {
  await ensureContentLoaded()
  const categories = getAllCategories()
  return (
    <>
      <SeoJsonLd
        data={[
          breadcrumbJsonLd([{ name: "Content Library", path: "/templates" }]),
          collectionPageJsonLd({
            name: "SaferU Content Library",
            description:
              "Free public safety social media graphics and captions for agencies.",
            path: "/templates",
          }),
        ]}
      />
      <TemplatesPageClient categories={categories} />
    </>
  )
}
