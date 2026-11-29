"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  discardLegacyUnscopedData,
  hasLegacyUnscopedData,
  importLegacyUnscopedData,
} from "@/lib/member-storage-scope"

/**
 * Press Center data used to live in browser storage shared by everyone using the browser.
 * We cannot tell whose it is, so it is never shown automatically. The signed-in member decides:
 * import it into their own account on this browser, or delete it.
 */
export function LegacyLocalDataNotice({
  memberId,
  onChanged,
}: {
  memberId: string
  onChanged: () => void
}) {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    setVisible(hasLegacyUnscopedData())
  }, [memberId])

  if (!visible) return null

  return (
    <div
      role="region"
      aria-label="Saved items from before account separation"
      className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
    >
      <p className="font-medium">We found drafts and events saved on this browser from an earlier version.</p>
      <p className="mt-0.5 text-xs">
        They are hidden so one person never sees another person&apos;s work on a shared computer. Import them
        only if they are yours; otherwise delete them.
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button
          size="sm"
          onClick={() => {
            importLegacyUnscopedData()
            setVisible(hasLegacyUnscopedData())
            onChanged()
          }}
        >
          These are mine: import them
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            discardLegacyUnscopedData()
            setVisible(false)
          }}
        >
          Delete them
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setVisible(false)}>
          Decide later
        </Button>
      </div>
    </div>
  )
}
