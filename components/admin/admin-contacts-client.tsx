"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  ContactRound,
  Download,
  Loader2,
  Mail,
  Search,
  Trash2,
  Upload,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { OutreachSignaturePreview, PlaceholderButtons } from "@/components/admin/outreach-composer"
import {
  insertPlaceholder,
  OUTREACH_DRAFT_STORAGE_KEY,
} from "@/lib/outreach-email"
import type { AdminContact } from "@/lib/contacts-store"

type Recipient = {
  id: string
  email: string
  name: string
  agency: string
  notes: string
  kind: "contact" | "member"
}

type ScheduledJob = {
  id: string
  subject: string
  sendAll: boolean
  recipientCount: number | null
  sendAt: number
  status: "scheduled" | "sending" | "sent" | "failed"
  sentCount: number
  failedCount: number
  error: string | null
}

export function AdminContactsClient() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [contacts, setContacts] = useState<AdminContact[]>([])
  const [members, setMembers] = useState<Recipient[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState("")
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [importing, setImporting] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [sending, setSending] = useState(false)
  const [subject, setSubject] = useState("")
  const [message, setMessage] = useState("")
  const [sendAt, setSendAt] = useState("")
  const [jobs, setJobs] = useState<ScheduledJob[]>([])
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const subjectRef = useRef<HTMLInputElement>(null)
  const messageRef = useRef<HTMLTextAreaElement>(null)
  const focusField = useRef<"subject" | "message">("message")

  const load = useCallback(async (q = "") => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/admin/contacts?q=${encodeURIComponent(q)}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Failed to load contacts")
      setContacts(data.contacts || [])
      setMembers(
        (data.members || []).map(
          (member: { id: string; email: string; name?: string; agency?: string }) => ({
            id: String(member.id),
            email: String(member.email),
            name: String(member.name || ""),
            agency: String(member.agency || ""),
            notes: "",
            kind: "member" as const,
          })
        )
      )
      setSelected(new Set())
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load")
    } finally {
      setLoading(false)
    }
  }, [])

  const loadJobs = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/contacts/scheduled")
      const data = await res.json()
      if (res.ok) setJobs(data.jobs || [])
    } catch {
      /* the list is optional */
    }
  }, [])

  useEffect(() => {
    void load()
    void loadJobs()
    try {
      const raw = sessionStorage.getItem(OUTREACH_DRAFT_STORAGE_KEY)
      if (raw) {
        const draft = JSON.parse(raw) as { subject?: string; message?: string }
        if (draft.subject) setSubject(draft.subject)
        if (draft.message) setMessage(draft.message)
        sessionStorage.removeItem(OUTREACH_DRAFT_STORAGE_KEY)
      }
    } catch {
      sessionStorage.removeItem(OUTREACH_DRAFT_STORAGE_KEY)
    }
    void fetch("/api/admin/contacts/scheduled/run", { method: "POST" }).finally(() => {
      void loadJobs()
    })
  }, [load, loadJobs])

  const insertToken = (token: string) => {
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

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    const contactRows: Recipient[] = contacts
      .filter((contact) => {
        if (!q) return true
        return (
          contact.email.includes(q) ||
          contact.name.toLowerCase().includes(q) ||
          contact.agency.toLowerCase().includes(q) ||
          contact.notes.toLowerCase().includes(q)
        )
      })
      .map((contact) => ({
        id: contact.id,
        email: contact.email,
        name: contact.name,
        agency: contact.agency,
        notes: contact.notes,
        kind: "contact" as const,
      }))
    const memberRows = members.filter((member) => {
      if (!q) return true
      return (
        member.email.toLowerCase().includes(q) ||
        member.name.toLowerCase().includes(q) ||
        member.agency.toLowerCase().includes(q)
      )
    })
    return [...contactRows, ...memberRows]
  }, [contacts, members, search])

  const allSelected = useMemo(
    () => rows.length > 0 && rows.every((row) => selected.has(row.id)),
    [rows, selected]
  )

  const toggleAll = () => {
    if (allSelected) {
      setSelected(new Set())
    } else {
      setSelected(new Set(rows.map((row) => row.id)))
    }
  }

  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleImport = async (file: File) => {
    setImporting(true)
    setStatus(null)
    setError(null)
    try {
      const form = new FormData()
      form.append("file", file)
      const res = await fetch("/api/admin/contacts", { method: "POST", body: form })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Import failed")
      setStatus(
        `Imported: ${data.added} added, ${data.updated} updated` +
          (data.invalid ? `, ${data.invalid} invalid skipped` : "")
      )
      await load(search)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed")
    } finally {
      setImporting(false)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  const handleDelete = async () => {
    const contactIds = [...selected].filter((id) => !id.startsWith("member:"))
    if (contactIds.length === 0) {
      setError("Member accounts stay on the Members page. Select a contact to delete it from this list.")
      return
    }
    if (!confirm(`Delete ${contactIds.length} contact${contactIds.length === 1 ? "" : "s"}?`)) return
    setDeleting(true)
    setError(null)
    try {
      const res = await fetch("/api/admin/contacts", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: contactIds }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Delete failed")
      setStatus(`Deleted ${data.deleted} contact${data.deleted === 1 ? "" : "s"}`)
      await load(search)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed")
    } finally {
      setDeleting(false)
    }
  }

  const handleExport = () => {
    window.location.href = `/api/admin/contacts/export?q=${encodeURIComponent(search)}`
  }

  const handleSend = async (sendAll: boolean, scheduled = false) => {
    if (!subject.trim() || !message.trim()) {
      setError("Subject and message are required")
      return
    }
    const ids = sendAll ? rows.map((row) => row.id) : [...selected]
    const count = ids.length
    if (count === 0) {
      setError(sendAll ? "No one to email" : "Select at least one person")
      return
    }
    if (scheduled && !sendAt) {
      setError("Pick a time to schedule the email.")
      return
    }
    const when = sendAt ? new Date(sendAt).toLocaleString() : ""
    if (
      !confirm(
        scheduled
          ? `Schedule this email for ${count} ${count === 1 ? "person" : "people"} at ${when}?`
          : `Send this email to ${count} ${count === 1 ? "person" : "people"} now? This uses Resend and cannot be undone.`
      )
    ) {
      return
    }
    setSending(true)
    setStatus(null)
    setError(null)
    try {
      const res = await fetch("/api/admin/contacts/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: subject.trim(),
          message: message.trim(),
          sendAll: false,
          ids,
          sendAt: scheduled ? new Date(sendAt).toISOString() : undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Send failed")
      if (data.scheduled) {
        setStatus(`Scheduled for ${count} ${count === 1 ? "person" : "people"}. The signature is added when it sends.`)
        setSendAt("")
        await loadJobs()
      } else {
        setStatus(
          `Sent ${data.sent} of ${data.total}` +
            (data.failed ? ` (${data.failed} failed)` : "")
        )
        if (data.errors?.length) {
          setError(data.errors.join(" · "))
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Send failed")
    } finally {
      setSending(false)
    }
  }

  const cancelJob = async (id: string) => {
    setError(null)
    try {
      const res = await fetch(`/api/admin/contacts/scheduled?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not cancel")
      setStatus("Scheduled email cancelled.")
      await loadJobs()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not cancel")
    }
  }

  return (
    <div className="space-y-6 p-8">
      <div>
        <h1 className="text-3xl font-bold text-gray-900">Contacts</h1>
        <p className="mt-1 text-gray-500">
          Choose contacts from the mailing list or SaferU members. The signature below is added to every
          email. Upload a CSV or export the contact list anytime.
        </p>
      </div>

      {(status || error) && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            error ? "border-red-200 bg-red-50 text-red-800" : "border-green-200 bg-green-50 text-green-800"
          }`}
        >
          {error || status}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Upload className="h-5 w-5" />
              Import CSV
            </CardTitle>
            <CardDescription>
              Supports <code>mail</code> / <code>email</code>, <code>First Name</code> +{" "}
              <code>Last Name</code>, optional <code>Created On</code>, <code>agency</code>,{" "}
              <code>notes</code>. Duplicates merge by email.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void handleImport(file)
              }}
            />
            <Button
              type="button"
              disabled={importing}
              onClick={() => fileRef.current?.click()}
            >
              {importing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
              {importing ? "Importing…" : "Upload CSV"}
            </Button>
            <Button type="button" variant="outline" onClick={handleExport}>
              <Download className="mr-2 h-4 w-4" />
              Export CSV
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Mail className="h-5 w-5" />
              Send email
            </CardTitle>
            <CardDescription>
              Use the buttons for {"{{name}}"}, {"{{agency}}"}, and {"{{email}}"}. The signature is added
              to every email. Max 500 recipients per send.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="contact-subject">Subject</Label>
              <Input
                id="contact-subject"
                ref={subjectRef}
                value={subject}
                onFocus={() => {
                  focusField.current = "subject"
                }}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="SaferU update for {{agency}}"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="contact-message">Message</Label>
              <Textarea
                id="contact-message"
                ref={messageRef}
                value={message}
                onFocus={() => {
                  focusField.current = "message"
                }}
                onChange={(e) => setMessage(e.target.value)}
                rows={6}
                placeholder={"Hi {{name}},\n\n…"}
              />
            </div>
            <PlaceholderButtons onInsert={insertToken} disabled={sending} />
            <OutreachSignaturePreview />
            <div className="space-y-1.5">
              <Label htmlFor="contact-send-at">Send at</Label>
              <Input
                id="contact-send-at"
                type="datetime-local"
                value={sendAt}
                onChange={(e) => setSendAt(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Leave this blank to send now. A scheduled email goes out at that time, or within 15
                minutes after.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={sending || selected.size === 0}
                onClick={() => void handleSend(false, false)}
              >
                {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Mail className="mr-2 h-4 w-4" />}
                Send to selected ({selected.size})
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={sending || rows.length === 0}
                onClick={() => void handleSend(true, false)}
              >
                Send to all listed ({rows.length})
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={sending || !sendAt || (selected.size === 0 && rows.length === 0)}
                onClick={() => void handleSend(selected.size === 0, true)}
              >
                Schedule {selected.size > 0 ? "selected" : "all listed"}
              </Button>
            </div>
            {jobs.length > 0 ? (
              <ul className="space-y-2 border-t pt-3 text-sm">
                {jobs.map((job) => (
                  <li key={job.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <span className="font-medium">{job.subject}</span>
                      <span className="text-muted-foreground">
                        {" "}
                        · {job.status} ·{" "}
                        {new Date(job.sendAt).toLocaleString("en-US", {
                          timeZone: "America/New_York",
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}{" "}
                        Eastern
                        {job.status === "sent" ? ` · sent ${job.sentCount}` : ""}
                      </span>
                    </span>
                    {job.status === "scheduled" ? (
                      <Button type="button" size="sm" variant="ghost" onClick={() => void cancelJob(job.id)}>
                        Cancel
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <ContactRound className="h-5 w-5" />
              People
            </CardTitle>
            <CardDescription>
              {loading
                ? "Loading…"
                : `${contacts.length} contact${contacts.length === 1 ? "" : "s"} · ${members.length} member${members.length === 1 ? "" : "s"}`}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                className="w-56 pl-8"
                placeholder="Search email, name, agency"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void load(search)
                }}
              />
            </div>
            <Button type="button" variant="secondary" onClick={() => void load(search)}>
              Search
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleting || selected.size === 0}
              onClick={() => void handleDelete()}
            >
              {deleting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
              Delete selected
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-muted/50 text-muted-foreground">
                <tr>
                  <th className="w-10 px-3 py-2">
                    <Checkbox
                      checked={allSelected}
                      onCheckedChange={toggleAll}
                      aria-label="Select all"
                    />
                  </th>
                  <th className="px-3 py-2 font-medium">List</th>
                  <th className="px-3 py-2 font-medium">Email</th>
                  <th className="px-3 py-2 font-medium">Name</th>
                  <th className="px-3 py-2 font-medium">Agency</th>
                  <th className="px-3 py-2 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-muted-foreground">
                      Loading…
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-muted-foreground">
                      No people yet. Upload a contact CSV, or members will appear here after they sign up.
                    </td>
                  </tr>
                ) : (
                  rows.map((person) => (
                    <tr key={person.id} className="border-t">
                      <td className="px-3 py-2">
                        <Checkbox
                          checked={selected.has(person.id)}
                          onCheckedChange={() => toggleOne(person.id)}
                          aria-label={`Select ${person.email}`}
                        />
                      </td>
                      <td className="px-3 py-2 text-slate-500">
                        {person.kind === "member" ? "Member" : "Contact"}
                      </td>
                      <td className="px-3 py-2 font-medium">{person.email}</td>
                      <td className="px-3 py-2">{person.name || "—"}</td>
                      <td className="px-3 py-2">{person.agency || "—"}</td>
                      <td className="max-w-[220px] truncate px-3 py-2 text-muted-foreground">
                        {person.notes || "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
