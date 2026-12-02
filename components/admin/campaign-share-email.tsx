"use client"

import { useEffect, useRef, useState } from "react"
import { Loader2, Mail } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { OutreachSignaturePreview, PlaceholderButtons } from "@/components/admin/outreach-composer"
import {
  campaignShareEmail,
  insertPlaceholder,
  OUTREACH_DRAFT_STORAGE_KEY,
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
  const published = Boolean(campaign.publishedArticleId)
  const subjectRef = useRef<HTMLInputElement>(null)
  const messageRef = useRef<HTMLTextAreaElement>(null)
  const focusField = useRef<"subject" | "message">("message")
  const edited = useRef(false)
  const seenPublished = useRef(campaign.publishedArticleId)
  const initial = campaignShareEmail(campaign)
  const [subject, setSubject] = useState(initial.subject)
  const [message, setMessage] = useState(initial.message)
  const [sendAt, setSendAt] = useState("")
  const [sending, setSending] = useState(false)

  useEffect(() => {
    const next = campaignShareEmail(campaign)
    const link = next.message.match(/https:\/\/saferu\.com\/whats-new\/[a-z0-9-]+/)?.[0]
    const justPublished = Boolean(campaign.publishedArticleId) && seenPublished.current !== campaign.publishedArticleId
    seenPublished.current = campaign.publishedArticleId
    if (!edited.current) {
      setSubject(next.subject)
      setMessage(next.message)
      return
    }
    if (!justPublished || !link) return
    setMessage((current) =>
      /https:\/\/saferu\.com\/whats-new\//.test(current)
        ? current.replace(/https:\/\/saferu\.com\/whats-new\/[a-z0-9-]+/g, link)
        : `${current.trim()}\n\n${link}`
    )
  }, [campaign])

  const insert = (token: string) => {
    edited.current = true
    const field = focusField.current === "subject" ? subjectRef.current : messageRef.current
    const current = focusField.current === "subject" ? subject : message
    const start = field?.selectionStart ?? current.length
    const end = field?.selectionEnd ?? current.length
    const next = insertPlaceholder(current, start, end, token)
    if (focusField.current === "subject") setSubject(next.value)
    else setMessage(next.value)
    requestAnimationFrame(() => {
      field?.focus()
      field?.setSelectionRange(next.cursor, next.cursor)
    })
  }

  const openInContacts = () => {
    sessionStorage.setItem(
      OUTREACH_DRAFT_STORAGE_KEY,
      JSON.stringify({ subject, message })
    )
    window.location.href = "/admin/contacts"
  }

  const send = async (scheduled: boolean) => {
    if (!published) {
      onError("Publish the article first so the email includes the live link.")
      return
    }
    if (!subject.trim() || !message.trim()) {
      onError("Subject and message are required")
      return
    }
    if (scheduled && !sendAt) {
      onError("Pick a time to schedule the email.")
      return
    }
    const when = sendAt ? new Date(sendAt).toLocaleString() : "now"
    if (
      !confirm(
        scheduled
          ? `Schedule this article email for everyone on the Contacts list at ${when}?`
          : "Send this article email to everyone on the Contacts list now?"
      )
    ) {
      return
    }
    setSending(true)
    try {
      const res = await fetch("/api/admin/contacts/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: subject.trim(),
          message: message.trim(),
          sendAll: true,
          sendAt: scheduled ? new Date(sendAt).toISOString() : undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not send the email")
      if (data.scheduled) {
        onNotice("Email scheduled for the Contacts list. The SaferU signature is added when it sends.")
        setSendAt("")
      } else {
        onNotice(
          `Sent ${data.sent} of ${data.total}` + (data.failed ? ` (${data.failed} failed)` : "")
        )
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not send the email")
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="space-y-3 border-t border-slate-100 px-6 py-5">
      <div>
        <p className="text-sm font-semibold text-slate-900">Email your list</p>
        <p className="mt-1 text-sm text-slate-600">
          {published
            ? "This note goes to the Contacts list and includes the live article link."
            : "Publish this article and the live link is filled in. You can edit the note now."}
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`share-subject-${campaign.id}`}>Subject</Label>
        <Input
          id={`share-subject-${campaign.id}`}
          ref={subjectRef}
          value={subject}
          onFocus={() => {
            focusField.current = "subject"
          }}
          onChange={(event) => {
            edited.current = true
            setSubject(event.target.value)
          }}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`share-message-${campaign.id}`}>Message</Label>
        <Textarea
          id={`share-message-${campaign.id}`}
          ref={messageRef}
          rows={6}
          value={message}
          onFocus={() => {
            focusField.current = "message"
          }}
          onChange={(event) => {
            edited.current = true
            setMessage(event.target.value)
          }}
        />
      </div>
      <PlaceholderButtons onInsert={insert} disabled={sending} />
      <OutreachSignaturePreview />
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1.5">
          <Label htmlFor={`share-when-${campaign.id}`}>Send at</Label>
          <Input
            id={`share-when-${campaign.id}`}
            type="datetime-local"
            value={sendAt}
            onChange={(event) => setSendAt(event.target.value)}
          />
        </div>
        <Button type="button" disabled={sending || !published} onClick={() => void send(false)}>
          {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Mail className="mr-2 h-4 w-4" />}
          Send now
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={sending || !published || !sendAt}
          onClick={() => void send(true)}
        >
          Schedule
        </Button>
        <Button type="button" variant="ghost" disabled={sending} onClick={openInContacts}>
          Open in Contacts
        </Button>
      </div>
    </div>
  )
}
