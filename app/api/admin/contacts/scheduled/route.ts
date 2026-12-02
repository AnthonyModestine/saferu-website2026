import { NextResponse } from "next/server"
import { checkAdminSession } from "@/lib/admin-auth"
import { cancelOutreach, listOutreachJobs } from "@/lib/outreach-schedule"

export async function GET() {
  const ok = await checkAdminSession()
  if (!ok) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const jobs = await listOutreachJobs()
  return NextResponse.json({
    jobs: jobs.map((job) => ({
      id: job.id,
      subject: job.subject,
      sendAll: job.sendAll,
      recipientCount: job.sendAll ? null : job.contactIds.length,
      sendAt: job.sendAt,
      status: job.status,
      sentCount: job.sentCount,
      failedCount: job.failedCount,
      error: job.error || null,
    })),
  })
}

export async function DELETE(request: Request) {
  const ok = await checkAdminSession()
  if (!ok) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const id = new URL(request.url).searchParams.get("id")?.trim() || ""
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 })
  const removed = await cancelOutreach(id)
  if (!removed) return NextResponse.json({ error: "That send is no longer scheduled." }, { status: 404 })
  return NextResponse.json({ ok: true })
}
