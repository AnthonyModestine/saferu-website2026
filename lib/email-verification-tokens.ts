/**
 * One-time email verification tokens.
 * Neon when configured; otherwise data/email-verification-tokens.json.
 * Tokens expire after 24 hours. Never log raw tokens.
 */

import { readFile, writeFile, mkdir } from "fs/promises"
import path from "path"
import { ensureSchema, getSql, isDatabaseConfigured } from "@/lib/db"

const EXPIRY_SECONDS = 60 * 60 * 24 // 24 hours

function dataDir(): string {
  return path.join(process.cwd(), "data")
}

function filePath(): string {
  return path.join(dataDir(), "email-verification-tokens.json")
}

interface TokenEntry {
  token: string
  email: string
  expiresAt: number
}

interface Store {
  tokens: TokenEntry[]
}

async function ensureFile(): Promise<Store> {
  try {
    const raw = await readFile(filePath(), "utf-8")
    const data = JSON.parse(raw) as Store
    return Array.isArray(data.tokens) ? data : { tokens: [] }
  } catch {
    return { tokens: [] }
  }
}

async function writeStore(store: Store): Promise<void> {
  await mkdir(dataDir(), { recursive: true })
  await writeFile(filePath(), JSON.stringify(store, null, 2), "utf-8")
}

function randomToken(): string {
  return crypto.randomUUID() + "-" + crypto.randomUUID().replace(/-/g, "")
}

async function dbCreateToken(email: string): Promise<string> {
  await ensureSchema()
  const db = getSql()
  const normalized = email.trim().toLowerCase()
  const token = randomToken()
  const expiresAt = Math.floor(Date.now() / 1000) + EXPIRY_SECONDS
  const now = Math.floor(Date.now() / 1000)

  await db`DELETE FROM email_verification_tokens WHERE email = ${normalized}`
  await db`DELETE FROM email_verification_tokens WHERE expires_at <= ${now}`
  await db`
    INSERT INTO email_verification_tokens (token, email, expires_at)
    VALUES (${token}, ${normalized}, ${expiresAt})
  `
  return token
}

async function dbConsumeToken(token: string): Promise<string | null> {
  await ensureSchema()
  const db = getSql()
  const now = Math.floor(Date.now() / 1000)
  const rows = await db`
    DELETE FROM email_verification_tokens
    WHERE token = ${token} AND expires_at > ${now}
    RETURNING email
  `
  const row = rows[0] as { email: string } | undefined
  return row?.email ?? null
}

/** Create a verification token for the given email. */
export async function createEmailVerificationToken(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase()
  if (isDatabaseConfigured()) {
    return dbCreateToken(normalized)
  }

  const store = await ensureFile()
  const token = randomToken()
  const expiresAt = Math.floor(Date.now() / 1000) + EXPIRY_SECONDS
  store.tokens = store.tokens.filter((t) => t.email.toLowerCase() !== normalized)
  store.tokens.push({ token, email: normalized, expiresAt })
  await writeStore(store)
  return token
}

/** Consume token: return email if valid, then remove (single-use). */
export async function consumeEmailVerificationToken(token: string): Promise<string | null> {
  if (!token?.trim()) return null
  if (isDatabaseConfigured()) {
    return dbConsumeToken(token.trim())
  }

  const store = await ensureFile()
  const now = Math.floor(Date.now() / 1000)
  const index = store.tokens.findIndex((t) => t.token === token && t.expiresAt > now)
  if (index === -1) return null
  const entry = store.tokens[index]
  store.tokens.splice(index, 1)
  await writeStore(store)
  return entry.email
}

export async function purgeEmailVerificationTokens(email: string): Promise<void> {
  const normalized = email.trim().toLowerCase()
  if (!normalized) return

  if (isDatabaseConfigured()) {
    await ensureSchema()
    await getSql()`DELETE FROM email_verification_tokens WHERE email = ${normalized}`
    return
  }

  try {
    const store = await ensureFile()
    store.tokens = store.tokens.filter((t) => t.email.toLowerCase() !== normalized)
    await writeStore(store)
  } catch {
    // ignore
  }
}
