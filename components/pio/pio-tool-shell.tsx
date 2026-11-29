"use client"

import React, { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { PIOSidebar } from "@/components/pio/sidebar"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { Menu } from "lucide-react"
import { Button } from "@/components/ui/button"
import { AgencyProvider } from "@/lib/agency-context"
import { EmailVerificationBanner } from "@/components/email-verification-banner"
import { TokenPackProvider } from "@/components/pio/token-pack-provider"
import { LegacyLocalDataNotice } from "@/components/pio/legacy-local-data-notice"
import { setActiveStorageScope } from "@/lib/member-storage-scope"

/**
 * Client chrome for Press Center (sidebar + mobile menu). Auth is enforced in the server layout.
 *
 * `memberId` is the server-verified member (null for guests). It scopes every client-side store
 * (history, events, templates, agency settings cache) so members sharing a browser never see each
 * other's data. The session is re-checked on the client; if the member changed or signed out, the
 * scope switches and the page subtree remounts so nothing from the previous member stays on screen.
 */
export function PioToolShell({
  children,
  memberId = null,
}: {
  children: React.ReactNode
  memberId?: string | null
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const pathname = usePathname()
  // undefined = client check not finished yet (trust the server prop until it is).
  const [verifiedId, setVerifiedId] = useState<string | null | undefined>(undefined)
  const [dataEpoch, setDataEpoch] = useState(0)

  const effectiveId = verifiedId === undefined ? memberId : verifiedId
  // Set during render (idempotent) so child effects always read/write under the right member.
  setActiveStorageScope(effectiveId)

  useEffect(() => {
    setSidebarOpen(false)
  }, [pathname])

  // Verify on mount and whenever the tab regains focus (another tab may have signed in a different
  // member on this browser; cookies are shared across tabs).
  useEffect(() => {
    let cancelled = false
    const verify = () => {
      fetch("/api/auth/session", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (cancelled || !data) return
          const id = typeof data.member?.id === "string" ? data.member.id : null
          setVerifiedId(id)
        })
        .catch(() => {
          // Keep the current scope when the check cannot run.
        })
    }
    verify()
    window.addEventListener("focus", verify)
    return () => {
      cancelled = true
      window.removeEventListener("focus", verify)
    }
  }, [memberId])

  return (
    <AgencyProvider key={`${effectiveId ?? "guest"}:${dataEpoch}`}>
      <div className="flex min-h-screen bg-[#eef2f8]">
        <div className="sticky top-0 hidden h-screen shrink-0 lg:block">
          <PIOSidebar />
        </div>

        <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
          <SheetContent side="left" className="w-[280px] border-0 bg-[#0B1B3A] p-0">
            <SheetTitle className="sr-only">Press Center navigation</SheetTitle>
            <PIOSidebar />
          </SheetContent>
        </Sheet>

        <div className="flex min-w-0 flex-1 flex-col">
          <EmailVerificationBanner />
          {effectiveId && (
            <LegacyLocalDataNotice
              memberId={effectiveId}
              onChanged={() => setDataEpoch((n) => n + 1)}
            />
          )}
          <div className="flex items-center gap-2 border-b border-[#d8e0ef] bg-white/80 px-4 py-3 backdrop-blur lg:hidden">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setSidebarOpen(true)}
              className="text-[#0f1c3f]"
            >
              <Menu className="h-5 w-5" />
            </Button>
            <Link href="/pio-tool" className="font-semibold text-[#0f1c3f]">
              SaferU Press Center
            </Link>
          </div>
          <main className="flex-1 overflow-auto p-4 sm:p-6 lg:p-8">
            <TokenPackProvider>{children}</TokenPackProvider>
          </main>
        </div>
      </div>
    </AgencyProvider>
  )
}
