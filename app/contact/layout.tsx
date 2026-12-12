import type { Metadata } from "next"
import { buildPageMetadata } from "@/lib/seo"

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title: "Contact SaferU — Support for Agencies",
    description:
      "Contact SaferU for Content Library or Press Center questions. Email support@saferu.com — built for police, fire, EMS, and emergency management teams.",
    path: "/contact",
    kind: "marketing",
  })
}

export default function ContactLayout({ children }: { children: React.ReactNode }) {
  return children
}
