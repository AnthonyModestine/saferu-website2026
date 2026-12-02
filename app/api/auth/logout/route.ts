import { NextResponse } from "next/server"
import { headers } from "next/headers"
import { clearMemberSession, memberSessionClearHeaders } from "@/lib/member-session"

export async function POST() {
  try {
    await clearMemberSession()
    const res = NextResponse.json({ ok: true })
    const host = (await headers()).get("host") || ""
    for (const cookie of await memberSessionClearHeaders(host)) {
      res.headers.append("Set-Cookie", cookie)
    }
    return res
  } catch {
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 })
  }
}
