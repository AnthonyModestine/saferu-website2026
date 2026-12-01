import "server-only"

import { after } from "next/server"

export function cronAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret) return false
  return (request.headers.get("authorization") || "") === `Bearer ${secret}`
}

export function continueAutomation(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim()
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host")
  if (!secret || !host) return false
  const proto = request.headers.get("x-forwarded-proto") || "https"
  const url = `${proto}://${host}/api/cron/weekly-campaigns`
  after(async () => {
    try {
      await fetch(url, {
        method: "GET",
        headers: { authorization: `Bearer ${secret}` },
        cache: "no-store",
      })
    } catch (err) {
      console.error("[weekly-campaigns] could not continue generation", err)
    }
  })
  return true
}
