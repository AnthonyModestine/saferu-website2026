import "server-only"

import { getContactsByIds, listContacts, type AdminContact } from "@/lib/contacts-store"
import {
  personalizeOutreach,
  renderOutreachHtml,
  renderOutreachText,
} from "@/lib/outreach-email"
import { sendHtmlEmail } from "@/lib/send-reset-email"

export const OUTREACH_MAX_RECIPIENTS = 500

export async function resolveOutreachRecipients(opts: {
  sendAll: boolean
  ids?: string[]
}): Promise<AdminContact[]> {
  if (opts.sendAll) return listContacts()
  return getContactsByIds(opts.ids || [])
}

export async function deliverOutreach(opts: {
  subject: string
  message: string
  sendAll: boolean
  ids?: string[]
}): Promise<{ sent: number; failed: number; total: number; errors: string[] }> {
  const recipients = await resolveOutreachRecipients(opts)
  if (recipients.length === 0) {
    return { sent: 0, failed: 0, total: 0, errors: ["No contacts to email"] }
  }
  if (recipients.length > OUTREACH_MAX_RECIPIENTS) {
    return {
      sent: 0,
      failed: 0,
      total: recipients.length,
      errors: [
        `Too many recipients (${recipients.length}). Max ${OUTREACH_MAX_RECIPIENTS} per send.`,
      ],
    }
  }

  let sent = 0
  let failed = 0
  const errors: string[] = []
  for (const contact of recipients) {
    const personalized = personalizeOutreach(opts.message, contact)
    const result = await sendHtmlEmail({
      to: contact.email,
      subject: personalizeOutreach(opts.subject, contact).slice(0, 200),
      html: renderOutreachHtml(personalized),
      text: renderOutreachText(personalized),
    })
    if (result.ok) {
      sent += 1
    } else {
      failed += 1
      if (errors.length < 10) errors.push(`${contact.email}: ${result.error || "failed"}`)
    }
  }
  return { sent, failed, total: recipients.length, errors }
}
