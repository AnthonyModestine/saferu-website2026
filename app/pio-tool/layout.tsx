import type { Metadata } from "next"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { getMemberSession } from "@/lib/member-session"
import { PioToolShell } from "@/components/pio/pio-tool-shell"

/** Press Center app is private — never index (marketing lives on / and /pricing). */
export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
    googleBot: { index: false, follow: false },
  },
  title: "Press Center - SaferU",
  description: "SaferU Press Center for subscribed agencies.",
}

/** Guest-accessible Press Center paths (marketing dashboard, subscribe, post-checkout). */
function isPublicPioPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, "") || "/"
  return (
    normalized === "/pio-tool" ||
    normalized === "/pio-tool/subscribe" ||
    normalized === "/pio-tool/checkout-success"
  )
}

export default async function PIOToolLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const h = await headers()
  const pathname = h.get("x-pathname")

  // Fail closed: if pathname is unknown, require a session (do not assume guest dashboard).
  const allowGuest = pathname != null && isPublicPioPath(pathname)
  // Always resolve the member (even on guest-accessible paths) so client-side storage is scoped
  // to the signed-in member on every Press Center page.
  let memberId: string | null = null
  try {
    const session = await getMemberSession()
    memberId = session?.memberId ?? null
  } catch {
    if (!allowGuest) redirect("/pio-tool?guest=1")
  }
  if (!allowGuest && !memberId) {
    redirect("/pio-tool?guest=1")
  }

  return <PioToolShell memberId={memberId}>{children}</PioToolShell>
}
