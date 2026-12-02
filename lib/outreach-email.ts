/**
 * Outreach mail shared by Contacts and Weekly Campaigns.
 * The signature is added when the email is sent. It is not part of the editable message.
 */

import { CANONICAL_ORIGIN } from "@/lib/seo-shared"
import { simpleCampaignArticleSlug } from "@/lib/weekly-campaigns/article-slug"

export const OUTREACH_DRAFT_STORAGE_KEY = "saferu-outreach-draft"

export const OUTREACH_PLACEHOLDERS = [
  { label: "Name", token: "{{name}}" },
  { label: "Agency", token: "{{agency}}" },
  { label: "Email", token: "{{email}}" },
] as const

export const OUTREACH_SIGNATURE_TEXT = `Stay Safe,
The SaferU Team

SaferU
${CANONICAL_ORIGIN.replace("https://", "")}
Better Communication Builds Safer Communities.`

const LOGO_URL = `${CANONICAL_ORIGIN}/images/saferu-logo.png`

export const OUTREACH_SIGNATURE_HTML = `
<p style="margin:1.6em 0 0.2em;">Stay Safe,<br>The SaferU Team</p>
<p style="margin:1em 0 0.4em;">
  <img src="${LOGO_URL}" alt="SaferU" width="148" style="display:block;border:0;height:auto;max-width:148px;">
</p>
<p style="margin:0.2em 0;"><a href="${CANONICAL_ORIGIN}" style="color:#1d4ed8;text-decoration:none;">saferu.com</a></p>
<p style="margin:0.35em 0 0;color:#334155;">Better Communication Builds Safer Communities.</p>
`.trim()

export type OutreachContact = {
  email: string
  name?: string
  agency?: string
}

export function insertPlaceholder(
  value: string,
  start: number,
  end: number,
  token: string
): { value: string; cursor: number } {
  const safeStart = Math.max(0, Math.min(start, value.length))
  const safeEnd = Math.max(safeStart, Math.min(end, value.length))
  return {
    value: value.slice(0, safeStart) + token + value.slice(safeEnd),
    cursor: safeStart + token.length,
  }
}

export function parseScheduleTime(value: string, now = Date.now()): number | null {
  const time = Date.parse(value)
  if (!Number.isFinite(time)) return null
  if (time < now + 60_000) return null
  if (time > now + 366 * 24 * 60 * 60 * 1000) return null
  return time
}

export function personalizeOutreach(template: string, contact: OutreachContact): string {
  const name = contact.name?.trim() || "there"
  return template
    .replace(/\{\{\s*name\s*\}\}/gi, name)
    .replace(/\{\{\s*agency\s*\}\}/gi, contact.agency?.trim() || "your agency")
    .replace(/\{\{\s*email\s*\}\}/gi, contact.email)
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

function linkify(escaped: string): string {
  return escaped.replace(
    /https?:\/\/[^\s<]+/g,
    (url) => `<a href="${url}" style="color:#1d4ed8;">${url}</a>`
  )
}

export function renderOutreachText(body: string): string {
  return `${body.trim()}\n\n${OUTREACH_SIGNATURE_TEXT}`
}

export function renderOutreachHtml(body: string): string {
  const paragraphs = linkify(escapeHtml(body.trim()))
    .split(/\n{2,}/)
    .map((paragraph) => `<p style="margin:0 0 1em;">${paragraph.replace(/\n/g, "<br>")}</p>`)
    .join("")
  return `
    <div style="font-family: Arial, sans-serif; max-width: 560px; line-height: 1.5; color: #1a365d;">
      ${paragraphs}
      ${OUTREACH_SIGNATURE_HTML}
    </div>
  `.trim()
}

export function campaignArticleUrl(campaign: {
  title: string
  publishedArticleId?: string
}): string {
  const slug = campaign.publishedArticleId?.trim() || simpleCampaignArticleSlug(campaign.title)
  return `${CANONICAL_ORIGIN}/whats-new/${slug}`
}

export function campaignShareEmail(campaign: {
  title: string
  summary: string
  whyThisWeek: string
  relevantEvent?: string
  publishedArticleId?: string
  outreachSubject?: string
  outreachMessage?: string
}): { subject: string; message: string } {
  const url = campaignArticleUrl(campaign)
  const subject = campaign.outreachSubject?.trim() || campaign.title.trim()
  const written = campaign.outreachMessage?.trim()
  if (written) {
    const withLink = /\{\{\s*articleUrl\s*\}\}/i.test(written)
      ? written.replace(/\{\{\s*articleUrl\s*\}\}/gi, url)
      : `${written}\n\n${url}`
    return { subject, message: withLink }
  }
  const why = campaign.relevantEvent?.trim() || campaign.whyThisWeek.trim()
  return {
    subject,
    message: `Hi {{name}},\n\n${why}\n\n${campaign.summary.trim()}\n\nThe article is ready to share:\n${url}`,
  }
}
