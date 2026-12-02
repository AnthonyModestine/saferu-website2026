import { NextResponse } from "next/server"
import { markMembersSeen } from "@/lib/admin-member-alerts"
import { unauthorizedIfNotAdmin } from "@/lib/require-admin-api"

export async function POST() {
  const denied = await unauthorizedIfNotAdmin()
  if (denied) return denied
  await markMembersSeen()
  return NextResponse.json({ ok: true })
}
