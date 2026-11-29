import { NextResponse } from "next/server"
import { getCompletedCheckoutSession } from "@/lib/stripe-checkout-session"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"
import { getMemberSession } from "@/lib/member-session"
import { productTokenAmount } from "@/lib/products"

export async function GET(request: Request) {
  const ip = getClientIp(request)
  if (!checkRateLimit(`stripe-cs:${ip}`, 30, 60 * 1000)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 })
  }

  const member = await getMemberSession()
  if (!member?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const sessionId = new URL(request.url).searchParams.get("session_id")?.trim() ?? ""
  if (!sessionId) {
    return NextResponse.json({ error: "Missing session_id" }, { status: 400 })
  }

  const summary = await getCompletedCheckoutSession(sessionId)
  if (!summary) {
    return NextResponse.json({ error: "Checkout session not found or not completed" }, { status: 404 })
  }

  const checkoutEmail = summary.email.trim().toLowerCase()
  const memberEmail = member.email.trim().toLowerCase()
  const memberIdMatch =
    Boolean(summary.memberId) && summary.memberId === member.memberId
  if (checkoutEmail !== memberEmail && !memberIdMatch) {
    return NextResponse.json({ error: "Checkout session not found or not completed" }, { status: 404 })
  }

  const tokens = summary.productId ? productTokenAmount(summary.productId) : 0
  return NextResponse.json({
    ok: true,
    productId: summary.productId,
    // Tokens in the purchased product (display only; crediting happens in the webhook).
    tokens: tokens > 0 ? tokens : null,
  })
}
