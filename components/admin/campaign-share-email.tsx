"use client"

import { useEffect, useRef, useState } from "react"
import { Copy, Mail } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { OutreachSignaturePreview } from "@/components/admin/outreach-composer"
import {
  campaignShareEmail,
  OUTREACH_DRAFT_STORAGE_KEY,
  OUTREACH_SIGNATURE_TEXT,
  stripOutreachSignature,
} from "@/lib/outreach-email"
import type { WeeklyCampaign } from "@/lib/weekly-campaigns/types"

export function CampaignShareEmail({
  campaign,
  onNotice,
  onError,
}: {
  campaign: WeeklyCampaign
  onNotice: (message: string) => void
  onError: (message: string) => void
}) {
  const [open, setOpen] = useState(false)
  const initial = campaignShareEmail(campaign)
  const [subject, setSubject] = useState(initial.subject)
  const [message, setMessage] = useState(initial.message)
  const edited = useRef(false)

  useEffect(() => {
    const next = campaignShareEmail(campaign)
    if (!edited.current) {
      setSubject(next.subject)
      setMessage(next.message)
      return
    }
    const link = next.message.match(/https:\/\/saferu\.com\/whats-new\/[a-z0-9-]+/)?.[0]
    if (!link) return
    setMessage((current) =>
      /https:\/\/saferu\.com\/whats-new\//.test(current)
        ? current.replace(/https:\/\/saferu\.com\/whats-new\/[a-z0-9-]+/g, link)
        : current
    )
  }, [campaign])

  const fullEmail = `Subject: ${subject.trim()}\n\n${stripOutreachSignature(message)}\n\n${OUTREACH_SIGNATURE_TEXT}`

  const copyEmail = async () => {
    try {
      await navigator.clipboard.writeText(fullEmail)
      onNotice("Email copied. Paste it into Contacts and choose who receives it.")
    } catch {
      onError("Could not copy the email. Select the text and copy it yourself.")
    }
  }

  const openInContacts = () => {
    sessionStorage.setItem(
      OUTREACH_DRAFT_STORAGE_KEY,
      JSON.stringify({ subject: subject.trim(), message: stripOutreachSignature(message) })
    )
    window.location.href = "/admin/contacts"
  }

  return (
    <div className="border-t border-slate-100 px-6 py-5">
      <Button type="button" variant="outline" onClick={() => setOpen((value) => !value)}>
        <Mail className="mr-2 h-4 w-4" />
        {open ? "Close email" : "Open email"}
      </Button>
      {open ? (
        <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-sm text-slate-600">
            This is the email. Copy it, then choose the members or contacts who should get it. The
            signature is part of every email.
          </p>
          <Input
            value={subject}
            onChange={(event) => {
              edited.current = true
              setSubject(event.target.value)
            }}
            aria-label="Email subject"
          />
          <Textarea
            rows={10}
            value={message}
            onChange={(event) => {
              edited.current = true
              setMessage(event.target.value)
            }}
            aria-label="Email message"
          />
          <OutreachSignaturePreview />
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => void copyEmail()}>
              <Copy className="mr-2 h-4 w-4" />
              Copy email
            </Button>
            <Button type="button" variant="outline" onClick={openInContacts}>
              Use in Contacts
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
