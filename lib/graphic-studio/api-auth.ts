import { NextResponse } from "next/server"
import { requirePressCenterAccess } from "@/lib/require-press-center"

export async function requireGraphicStudioAccess(
  request: Request,
  rateKey: string,
  rateLimit = 30,
  ipLimit = 60
): Promise<{ session: { email: string; memberId: string } } | NextResponse> {
  return requirePressCenterAccess(request, rateKey, rateLimit, ipLimit)
}
