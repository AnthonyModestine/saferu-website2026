export type IpPlace = {
  city: string | null
  country: string | null
}

function cleanPlace(value: string | null | undefined): string | null {
  const text = value?.replace(/\s+/g, " ").trim()
  if (!text || /^(unknown|undefined|null|-)$/i.test(text)) return null
  return text
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export function countryName(code: string): string {
  const clean = code.trim().toUpperCase()
  if (!/^[A-Z]{2}$/.test(clean)) return cleanPlace(code) || code.trim()
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(clean) || clean
  } catch {
    return clean
  }
}

export function displayCountry(value: string | null | undefined): string | null {
  const clean = cleanPlace(value)
  if (!clean) return null
  if (/^[A-Za-z]{2}$/.test(clean)) return countryName(clean)
  return clean
}

/** City and country attached to the request by the host, when it sends them. */
export function locationFromVercelHeaders(headers: { get(name: string): string | null }): IpPlace {
  const city = cleanPlace(safeDecode(headers.get("x-vercel-ip-city") || ""))
  const countryCode = headers.get("x-vercel-ip-country")?.trim() || ""
  const country =
    countryCode && !/^(xx|zz|t1)$/i.test(countryCode) ? countryName(countryCode) : null
  return { city, country }
}

/** ipwho.is JSON. A failed lookup returns null. */
export function parseIpLocationPayload(data: unknown): IpPlace | null {
  if (!data || typeof data !== "object") return null
  const row = data as { success?: boolean; city?: unknown; country?: unknown }
  if (row.success === false) return null
  const city = typeof row.city === "string" ? cleanPlace(row.city) : null
  const country = typeof row.country === "string" ? cleanPlace(row.country) : null
  if (!city && !country) return null
  return { city, country }
}

export function isLocalNetworkIp(ip: string): boolean {
  const value = ip.trim().toLowerCase()
  if (!value || value === "unknown") return false
  if (value === "::1" || value === "0.0.0.0") return true
  const v4 = value.startsWith("::ffff:") ? value.slice(7) : value
  if (v4 === "127.0.0.1" || v4.startsWith("127.") || v4.startsWith("10.") || v4.startsWith("192.168.")) {
    return true
  }
  const [first, second] = v4.split(".")
  if (first === "172") {
    const block = Number(second)
    if (block >= 16 && block <= 31) return true
  }
  if (value.startsWith("fc") || value.startsWith("fd") || value.startsWith("fe80:")) return true
  return false
}

/** A public address we can send to a location lookup. */
export function isLookupIp(ip: string): boolean {
  const value = ip.trim()
  if (!value || value === "unknown" || value.length > 80 || isLocalNetworkIp(value)) return false
  return /^[0-9a-f:.]+$/i.test(value)
}

export function visitorLocationLabel(opts: { ip: string; city?: string | null; country?: string | null }): string {
  if (isLocalNetworkIp(opts.ip)) return "Local network"
  const city = cleanPlace(opts.city)
  const country = displayCountry(opts.country)
  if (city && country) return `${city}, ${country}`
  return country || city || "Location not available"
}

export async function lookupIpLocation(ip: string): Promise<IpPlace | null> {
  if (!isLookupIp(ip)) return null
  const response = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(4000),
  })
  if (!response.ok) return null
  return parseIpLocationPayload(await response.json())
}
