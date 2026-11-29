"use client"

import { formatReleaseDateDisplay } from "./press-release-dates"

export interface PressReleaseData {
  agencyName: string
  city: string
  state: string
  releaseDate: string
  caseNumber?: string
  content: string
  contactName: string
  contactPhone: string
  contactPhone2?: string
  contactEmail: string
  logoUrl?: string
  boilerplate?: string
  documentLabel?: string
  includeContactSection?: boolean
  /** Optional release headline, printed under the dateline. */
  headline?: string
}

/**
 * Splits a generated press release ("Headline\n\nCITY, ST – Date – For Immediate Release\n\nbody…
 * \n\nMedia Contact:\n…") into its headline and body. The PDF supplies its own header, dateline and
 * media-contact block, so repeating them from the draft duplicated the dateline and contact info.
 * Tolerates markdown bold (`**Media Contact:**`), CRLF, and drafts without a dateline.
 */
export function splitPressRelease(content: string): { headline: string; body: string } {
  const text = String(content ?? "").replace(/\r\n/g, "\n").trim()
  const withoutContact = text.split(/\n\s*\n\s*(?:\*\*)?\s*Media Contact\b/i)[0].trim() || text
  const m = withoutContact.match(/^([\s\S]*?)\n*[^\n]*For Immediate Release[^\n]*\n+([\s\S]*)$/i)
  if (!m) return { headline: "", body: withoutContact }
  const headlineLines = m[1].split("\n").map((l) => l.trim()).filter(Boolean)
  const headline = (headlineLines[headlineLines.length - 1] || "").replace(/^\*+|\*+$/g, "").trim()
  const body = m[2].trim()
  return { headline, body: body || withoutContact }
}

/** Escape text for safe interpolation into the generated print document. */
export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

/** Only allow image URLs that cannot execute script in the print window. */
export function safeImageUrl(url: string | undefined | null): string {
  const value = String(url ?? "").trim()
  if (!value) return ""
  if (/^https?:\/\//i.test(value)) return value
  if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml);/i.test(value)) return value
  if (value.startsWith("/") && !value.startsWith("//")) return value
  return ""
}

function nonEmpty(value: string | undefined | null): string {
  return String(value ?? "").trim()
}

/**
 * Builds the printable HTML. Pure and escaped so it can be unit-tested and so
 * AI output / agency settings can never inject markup into the print window.
 * Empty contact fields are omitted (never printed as placeholder text).
 */
export function buildPressReleaseHtml(data: PressReleaseData): string {
  const agencyName = nonEmpty(data.agencyName)
  const label = nonEmpty(data.documentLabel) || "PRESS RELEASE"
  const logoSrc = safeImageUrl(data.logoUrl)
  const logoHtml = logoSrc
    ? `<img src="${escapeHtml(logoSrc)}" alt="${escapeHtml(agencyName)} Logo" style="max-height: 80px; max-width: 160px; object-fit: contain; display: block;" />`
    : ""

  const headerLogo = `<div class="header-logo">${logoHtml}</div>`
  const caseNumber = nonEmpty(data.caseNumber)
  const headerCenter = `
    ${agencyName ? `<h1 class="agency-name">${escapeHtml(agencyName)}</h1>` : ""}
    <div class="release-type">${escapeHtml(label)}</div>
    <div class="release-info">
      ${caseNumber ? `Case #: ${escapeHtml(caseNumber)}<br>` : ""}
      FOR IMMEDIATE RELEASE
    </div>
  `

  const boilerplate = nonEmpty(data.boilerplate)
  const boilerplateHtml = boilerplate
    ? `<div style="margin-top: 30px; padding-top: 20px; border-top: 1px solid #e5e7eb; font-size: 11px; color: #6b7280; line-height: 1.6;">
        ${escapeHtml(boilerplate)}
       </div>`
    : ""

  const location = [nonEmpty(data.city), nonEmpty(data.state)]
    .filter(Boolean)
    .map((part) => part.toUpperCase())
    .join(", ")
  const releaseDate = formatReleaseDateDisplay(nonEmpty(data.releaseDate))
  const datelineText = [location, releaseDate].filter(Boolean).join(" — ")
  const datelineHtml = datelineText
    ? `<div class="dateline">${escapeHtml(datelineText)}</div>`
    : ""

  const headlineText = nonEmpty(data.headline)
  const headlineHtml = headlineText ? `<h2 class="headline">${escapeHtml(headlineText)}</h2>` : ""

  const paragraphs = String(data.content ?? "")
    .split("\n")
    .filter((p) => p.trim())
    .map((p) => `<p>${escapeHtml(p)}</p>`)
    .join("")

  const contactLines = [
    nonEmpty(data.contactName),
    agencyName,
    nonEmpty(data.contactPhone) ? `Phone: ${nonEmpty(data.contactPhone)}` : "",
    nonEmpty(data.contactPhone2) ? `Secondary: ${nonEmpty(data.contactPhone2)}` : "",
    nonEmpty(data.contactEmail) ? `Email: ${nonEmpty(data.contactEmail)}` : "",
  ].filter(Boolean)
  const hasContactDetails = Boolean(
    nonEmpty(data.contactName) ||
      nonEmpty(data.contactPhone) ||
      nonEmpty(data.contactPhone2) ||
      nonEmpty(data.contactEmail)
  )
  const contactHtml =
    data.includeContactSection !== false && hasContactDetails
      ? `
  <div class="contact-section">
    <div class="contact-title">Media Contact:</div>
    <div class="contact-info">
      ${contactLines.map((line) => escapeHtml(line)).join("<br>")}
    </div>
  </div>
  `
      : ""

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(label)}${agencyName ? ` - ${escapeHtml(agencyName)}` : ""}</title>
  <style>
    @page {
      size: letter;
      margin: 1in;
    }
    
    * {
      box-sizing: border-box;
    }
    
    body {
      font-family: 'Georgia', 'Times New Roman', serif;
      font-size: 12pt;
      line-height: 1.6;
      color: #1a1a1a;
      max-width: 8.5in;
      margin: 0 auto;
      padding: 0;
    }
    
    .header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 24px;
      margin-bottom: 30px;
      padding-bottom: 20px;
      border-bottom: 2px solid #1a365d;
    }
    
    .header-logo {
      flex: 0 0 auto;
      width: 160px;
      min-height: 80px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    
    .header-center {
      flex: 1 1 auto;
      text-align: center;
      min-width: 0;
      padding: 0 12px;
    }
    
    .agency-name {
      font-size: 18pt;
      font-weight: bold;
      color: #1a365d;
      text-transform: uppercase;
      letter-spacing: 1px;
      margin: 0 0 5px 0;
    }
    
    .release-type {
      font-size: 14pt;
      font-weight: bold;
      color: #1a365d;
      margin: 10px 0;
    }
    
    .release-info {
      font-size: 11pt;
      color: #4a5568;
      margin-top: 10px;
    }
    
    .dateline {
      font-weight: bold;
      margin-bottom: 15px;
    }

    .headline {
      font-size: 15pt;
      font-weight: bold;
      color: #1a365d;
      margin: 0 0 12px 0;
      line-height: 1.3;
    }
    
    .content {
      text-align: justify;
      margin: 20px 0;
    }
    
    .content p {
      margin-bottom: 15px;
      text-indent: 0;
    }
    
    .contact-section {
      margin-top: 40px;
      padding-top: 20px;
      border-top: 1px solid #e5e7eb;
    }
    
    .contact-title {
      font-weight: bold;
      font-size: 11pt;
      margin-bottom: 10px;
      color: #1a365d;
    }
    
    .contact-info {
      font-size: 11pt;
      line-height: 1.8;
    }
    
    .end-marker {
      text-align: center;
      font-size: 14pt;
      font-weight: bold;
      margin-top: 40px;
      color: #1a365d;
    }
    
    .footer {
      margin-top: 40px;
      padding-top: 15px;
      border-top: 1px solid #e5e7eb;
      font-size: 10pt;
      color: #6b7280;
      text-align: center;
    }

    @media print {
      body {
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
    }
  </style>
</head>
<body>
  <div class="header">
    ${headerLogo}
    <div class="header-center">
      ${headerCenter}
    </div>
    ${headerLogo}
  </div>
  
  ${datelineHtml}
  ${headlineHtml}
  
  <div class="content">
    ${paragraphs}
  </div>
  
  ${contactHtml}
  
  <div class="end-marker">###</div>
  
  ${boilerplateHtml}
</body>
</html>
`
}

export async function generatePressReleasePDF(data: PressReleaseData): Promise<void> {
  // Create a new window for printing
  const printWindow = window.open("", "_blank")
  if (!printWindow) {
    alert("Please allow popups to download PDF")
    return
  }

  printWindow.document.write(buildPressReleaseHtml(data))
  printWindow.document.close()

  // Print once, after images (logo) have had a chance to load. `onload` can fire before
  // the handler is attached on some browsers, so also schedule a fallback.
  let printed = false
  const printOnce = () => {
    if (printed) return
    printed = true
    printWindow.focus()
    printWindow.print()
  }
  printWindow.onload = () => setTimeout(printOnce, 250)
  setTimeout(printOnce, 1500)
}

// Alternative: Generate PDF using canvas/jsPDF approach for better control
export async function downloadPressReleasePDF(data: PressReleaseData): Promise<void> {
  // For now, use the print approach which works reliably
  // In production, you could use a library like jsPDF or html2pdf.js
  await generatePressReleasePDF(data)
}
