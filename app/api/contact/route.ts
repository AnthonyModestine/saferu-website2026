import { NextResponse } from "next/server"
import { addTicket } from "@/lib/tickets-store"
import { contactHumanSecret, verifyContactHumanChallenge } from "@/lib/contact-human"
import { contactBodyHasFile, plainContactMessage } from "@/lib/contact-message"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"

export async function POST(request: Request) {
  const ip = getClientIp(request)
  if (!checkRateLimit(`contact:${ip}`, 5, 60 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many requests. Please try again later." }, { status: 429 })
  }

  const contentType = request.headers.get("content-type") || ""
  if (contentType.includes("multipart/form-data") || contentType.includes("application/octet-stream")) {
    return NextResponse.json(
      { error: "Files are not accepted. Send a text message only." },
      { status: 400 }
    )
  }

  try {
    const body = await request.json()
    if (contactBodyHasFile(body)) {
      return NextResponse.json(
        { error: "Files are not accepted. Send a text message only." },
        { status: 400 }
      )
    }

    const website = typeof body.website === "string" ? body.website.trim() : ""
    if (website) {
      return NextResponse.json({ ok: true }, { status: 201 })
    }

    const secret = contactHumanSecret()
    const humanToken = typeof body.humanToken === "string" ? body.humanToken : ""
    const humanAnswer = typeof body.humanAnswer === "string" ? body.humanAnswer : ""
    if (!secret || !verifyContactHumanChallenge(humanToken, humanAnswer, Date.now(), secret)) {
      return NextResponse.json(
        { error: "Please answer the human check and try again." },
        { status: 400 }
      )
    }

    const name = typeof body.name === "string" ? body.name.trim().slice(0, 100) : ""
    const email = typeof body.email === "string" ? body.email.trim().slice(0, 200) : ""
    const agency = typeof body.agency === "string" ? body.agency.trim().slice(0, 200) : undefined
    const topic = typeof body.topic === "string" ? body.topic.trim().slice(0, 100) : "general"
    const message = plainContactMessage(typeof body.message === "string" ? body.message : "")

    if (!name || !email) {
      return NextResponse.json({ error: "Name and email are required" }, { status: 400 })
    }
    if (!message) {
      return NextResponse.json({ error: "Message is required" }, { status: 400 })
    }

    const { id } = await addTicket({ name, email, agency, topic, message })
    return NextResponse.json({ ok: true, id }, { status: 201 })
  } catch {
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 })
  }
}
