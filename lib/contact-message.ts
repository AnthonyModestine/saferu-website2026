/**
 * Contact messages are plain text. No file, HTML, or embedded document is stored.
 */

const FILE_FIELD = /^(file|files|attachment|attachments|document|documents|upload|uploads)$/i
const DATA_FILE =
  /data:(?:application|image|text)\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]{40,}/gi

export function contactBodyHasFile(body: unknown): boolean {
  if (!body || typeof body !== "object") return false
  return Object.keys(body as Record<string, unknown>).some((key) => FILE_FIELD.test(key))
}

export function plainContactMessage(raw: string): string {
  return raw
    .replace(/\0/g, "")
    .replace(DATA_FILE, "[file removed]")
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .trim()
    .slice(0, 5000)
}
