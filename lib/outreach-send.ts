import "server-only"

import { getContactsByIds, listContacts, type AdminContact } from "@/lib/contacts-store"
import { getFreeMembers } from "@/lib/members-store"
import {
  personalizeOutreach,
  renderOutreachHtml,
  renderOutreachText,
} from "@/lib/outreach-email"
import { sendHtmlEmail } from "@/lib/send-reset-email"

export const OUTREACH_MAX_RECIPIENTS = 500

export const MEMBER_RECIPIENT_PREFIX = "member:"

export async function resolveOutreachRecipients(opts: {
  sendAll: boolean
  ids?: string[]
}): Promise<AdminContact[]> {
  if (opts.sendAll) return listContacts()
  const ids = opts.ids || []
  const contactIds = ids.filter((id) => !id.startsWith(MEMBER_RECIPIENT_PREFIX))
  const memberIds = new Set(
    ids
      .filter((id) => id.startsWith(MEMBER_RECIPIENT_PREFIX))
      .map((id) => id.slice(MEMBER_RECIPIENT_PREFIX.length))
  )
  const contacts = await getContactsByIds(contactIds)
  const members =
    memberIds.size === 0
      ? []
      : (await getFreeMembers())
          .filter((member) => memberIds.has(member.id))
          .map(
            (member): AdminContact => ({
              id: `${MEMBER_RECIPIENT_PREFIX}${member.id}`,
              email: member.email,
              name: member.name || "",
              agency: member.agency || "",
              notes: "",
              source: "member",
              createdAt: member.createdAt,
              updatedAt: member.createdAt,
            })
          )
  const seen = new Set<string>()
  const people: AdminContact[] = []
  for (const person of [...contacts, ...members]) {
    const email = person.email.trim().toLowerCase()
    if (!email || seen.has(email)) continue
    seen.add(email)
    people.push(person)
  }
  return people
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
