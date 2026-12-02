"use client"

import { Button } from "@/components/ui/button"
import { OUTREACH_PLACEHOLDERS } from "@/lib/outreach-email"

export function PlaceholderButtons({
  onInsert,
  disabled,
}: {
  onInsert: (token: string) => void
  disabled?: boolean
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted-foreground">Insert</span>
      {OUTREACH_PLACEHOLDERS.map((item) => (
        <Button
          key={item.token}
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => onInsert(item.token)}
        >
          {item.label}
        </Button>
      ))}
    </div>
  )
}

export function OutreachSignaturePreview() {
  return (
    <div className="rounded-md border bg-slate-50 px-3 py-3 text-sm text-slate-700">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
        Added to every email
      </p>
      <p className="mt-2">
        Stay Safe,
        <br />
        The SaferU Team
      </p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/images/saferu-logo.png" alt="SaferU" className="mt-3 h-10 w-auto" />
      <p className="mt-2">
        <a href="https://saferu.com" className="text-blue-700 underline">
          saferu.com
        </a>
      </p>
      <p>Better Communication Builds Safer Communities.</p>
    </div>
  )
}
