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

/** Drop a pasted signature so sending does not add it a second time. */
export function stripOutreachSignature(body: string): string {
  return body.replace(/\n*Stay Safe,\s*\nThe SaferU Team[\s\S]*$/i, "").trim()
}

export function renderOutreachText(body: string): string {
  return `${stripOutreachSignature(body)}\n\n${OUTREACH_SIGNATURE_TEXT}`
}

export function renderOutreachHtml(body: string): string {
  const paragraphs = linkify(escapeHtml(stripOutreachSignature(body)))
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

function sentence(value: string): string {
  const clean = value.replace(/\s+/g, " ").trim()
  if (!clean) return ""
  return /[.!?]$/.test(clean) ? clean : `${clean}.`
}

function tipPhrase(headlines: string[]): string {
  const tips = headlines
    .map((headline) => headline.replace(/\s+/g, " ").trim().replace(/[.?!]+$/, ""))
    .filter(Boolean)
    .slice(0, 3)
    .map((tip) => tip.charAt(0).toLowerCase() + tip.slice(1))
  if (tips.length === 0) return ""
  if (tips.length === 1) return tips[0] || ""
  if (tips.length === 2) return `${tips[0]} and ${tips[1]}`
  return `${tips.slice(0, -1).join(", ")}, and ${tips[tips.length - 1]}`
}

function outreachHasSubstance(text: string): boolean {
  return text.length >= 220 && /remind your residents/i.test(text)
}

export function campaignShareEmail(campaign: {
  title: string
  summary: string
  whyThisWeek: string
  relevantEvent?: string
  publishedArticleId?: string
  outreachSubject?: string
  outreachMessage?: string
  posts?: Array<{ headline?: string; message?: string }>
}): { subject: string; message: string } {
  const url = campaignArticleUrl(campaign)
  const title = campaign.title.trim()
  const subject = campaign.outreachSubject?.trim() || title
  const written = campaign.outreachMessage?.trim() || ""
  if (outreachHasSubstance(written)) {
    const withLink = /\{\{\s*articleUrl\s*\}\}/i.test(written)
      ? written.replace(/\{\{\s*articleUrl\s*\}\}/gi, url)
      : written.includes(url)
        ? written
        : `${written}\n\nFind ${title} here:\n${url}`
    return { subject, message: withLink }
  }

  const scene = [campaign.relevantEvent, campaign.whyThisWeek, campaign.summary]
    .map((part) => sentence(part || ""))
    .filter(Boolean)
  const support = sentence(campaign.posts?.find((post) => post.message?.trim())?.message || "")
  if (support && !scene.some((part) => part.slice(0, 48) === support.slice(0, 48))) {
    scene.push(support)
  }
  const tips = tipPhrase((campaign.posts || []).map((post) => post.headline || ""))
  const remind = tips
    ? `Remind your residents how to avoid becoming a victim: ${tips}.`
    : "Remind your residents how to avoid becoming a victim."
  return {
    subject,
    message: `Hi {{name}},\n\n${scene.join(" ")}\n\n${remind}\n\nFind ${title} here:\n${url}`,
  }
}
