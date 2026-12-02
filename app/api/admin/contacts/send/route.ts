import { NextResponse } from "next/server"
import { checkAdminSession } from "@/lib/admin-auth"
import { parseScheduleTime } from "@/lib/outreach-email"
import { scheduleOutreach } from "@/lib/outreach-schedule"
import { deliverOutreach, OUTREACH_MAX_RECIPIENTS, resolveOutreachRecipients } from "@/lib/outreach-send"

export const maxDuration = 300

export async function POST(request: Request) {
  const ok = await checkAdminSession()
  if (!ok) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  try {
    const body = await request.json()
    const subject = typeof body.subject === "string" ? body.subject.trim() : ""
    const message = typeof body.message === "string" ? body.message.trim() : ""
    const ids = Array.isArray(body.ids) ? body.ids.map(String) : []
    const sendAll = body.sendAll === true
    const sendAtRaw = typeof body.sendAt === "string" ? body.sendAt.trim() : ""

    if (!subject || subject.length > 200) {
      return NextResponse.json({ error: "Subject is required (max 200 chars)" }, { status: 400 })
    }
    if (!message || message.length > 20000) {
      return NextResponse.json({ error: "Message is required (max 20,000 chars)" }, { status: 400 })
    }
    if (!sendAll && ids.length === 0) {
      return NextResponse.json({ error: "Select contacts or choose send all" }, { status: 400 })
    }

    const recipients = await resolveOutreachRecipients({ sendAll, ids })
    if (recipients.length === 0) {
      return NextResponse.json({ error: "No contacts to email" }, { status: 400 })
    }
    if (recipients.length > OUTREACH_MAX_RECIPIENTS) {
      return NextResponse.json(
        {
          error: `Too many recipients (${recipients.length}). Max ${OUTREACH_MAX_RECIPIENTS} per send. Narrow the selection.`,
        },
        { status: 400 }
      )
    }

    if (sendAtRaw) {
      const sendAt = parseScheduleTime(sendAtRaw)
      if (!sendAt) {
        return NextResponse.json({ error: "Pick a time at least a minute from now." }, { status: 400 })
      }
      const job = await scheduleOutreach({ subject, message, sendAll, ids, sendAt })
      return NextResponse.json({
        ok: true,
        scheduled: true,
        id: job.id,
        sendAt: job.sendAt,
        total: recipients.length,
      })
    }

    const result = await deliverOutreach({ subject, message, sendAll, ids })
    return NextResponse.json({
      ok: result.failed === 0 && result.sent > 0,
      scheduled: false,
      ...result,
    })
  } catch (err) {
    console.error("[admin/contacts/send]", err)
    return NextResponse.json({ error: "Send failed" }, { status: 500 })
  }
}
