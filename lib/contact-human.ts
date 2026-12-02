import { createHmac, timingSafeEqual } from "node:crypto"

const MIN_AGE_SECONDS = 3
const MAX_AGE_SECONDS = 30 * 60

export function contactHumanSecret(): string | null {
  const secret =
    process.env.CONTACT_HUMAN_SECRET?.trim() || process.env.CRON_SECRET?.trim() || ""
  if (secret) return secret
  if (process.env.NODE_ENV !== "production") return "dev-contact-human"
  return null
}

function sign(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body).digest("base64url")
}

export function issueContactHumanChallenge(
  nowMs: number,
  secret: string,
  roll: () => number = Math.random
): { token: string; prompt: string } {
  const a = 2 + Math.floor(roll() * 8)
  const b = 2 + Math.floor(roll() * 8)
  const issued = Math.floor(nowMs / 1000)
  const body = `${issued}.${a}.${b}`
  return {
    token: `${body}.${sign(body, secret)}`,
    prompt: `What is ${a} + ${b}?`,
  }
}

export function verifyContactHumanChallenge(
  token: string,
  answer: string,
  nowMs: number,
  secret: string
): boolean {
  const parts = token.split(".")
  if (parts.length !== 4) return false
  const [issuedRaw, aRaw, bRaw, sig] = parts
  const issued = Number(issuedRaw)
  const a = Number(aRaw)
  const b = Number(bRaw)
  if (!Number.isInteger(issued) || !Number.isInteger(a) || !Number.isInteger(b)) return false
  if (a < 2 || a > 9 || b < 2 || b > 9) return false
  const age = Math.floor(nowMs / 1000) - issued
  if (age < MIN_AGE_SECONDS || age > MAX_AGE_SECONDS) return false
  const body = `${issued}.${a}.${b}`
  const expected = sign(body, secret)
  const left = Buffer.from(sig)
  const right = Buffer.from(expected)
  if (left.length !== right.length) return false
  if (!timingSafeEqual(left, right)) return false
  return String(answer).trim() === String(a + b)
}
