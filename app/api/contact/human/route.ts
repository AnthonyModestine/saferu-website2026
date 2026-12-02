import { NextResponse } from "next/server"
import { contactHumanSecret, issueContactHumanChallenge } from "@/lib/contact-human"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"

export async function GET(request: Request) {
  const ip = getClientIp(request)
  if (!checkRateLimit(`contact-human:${ip}`, 30, 60 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many requests. Please try again later." }, { status: 429 })
  }
  const secret = contactHumanSecret()
  if (!secret) {
    return NextResponse.json({ error: "Human check is not available." }, { status: 503 })
  }
  const challenge = issueContactHumanChallenge(Date.now(), secret)
  return NextResponse.json(challenge)
}
