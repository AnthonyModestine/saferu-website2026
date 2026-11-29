/**
 * Failed-password-login lockout (member + admin).
 *
 * - 3 consecutive failures for an account key -> password login locked for 15 minutes (fixed).
 * - Attempts during lockout never extend the lock and never change the counter.
 * - Counter resets on successful login or when a lockout expires.
 * - Durable in Neon (`login_attempt_state`); in-memory fallback ONLY when no DB is configured
 *   (local dev / unit tests). On Vercel Preview/Production a missing DB throws (fail closed).
 * - Every state transition is a single atomic SQL statement (safe across concurrent requests / instances).
 * - Keys are SHA-256 hashes of the normalized identifier; the same lock applies whether or not the
 *   account exists, so responses never reveal account existence.
 *
 * Never logs or stores passwords or tokens.
 */

import { createHash, randomUUID } from "crypto"
import { ensureSchema, getSql, isDatabaseConfigured } from "@/lib/db"

export const MAX_FAILURES = 3
export const LOCKOUT_MS = 15 * 60 * 1000

export const LOCKOUT_MESSAGE =
  "For your security, sign-in is temporarily unavailable after multiple unsuccessful attempts. Please try again in 15 minutes."

export type LoginScope = "member" | "admin"

export interface LockoutStatus {
  locked: boolean
  failedCount: number
  /** Failures left before lockout (0 when locked). */
  attemptsRemaining: number
  lockedUntilMs: number | null
  /** Milliseconds until the lock expires (0 when not locked). */
  retryAfterMs: number
}

export interface FailedAttemptResult extends LockoutStatus {
  /** True only for the request that tripped the lock. */
  newlyLocked: boolean
}

export interface LockoutOptions {
  /** Injected clock for tests. Defaults to Date.now(). */
  nowMs?: number
  /** Raw client IP; only a truncated hash is persisted in security events. */
  ip?: string
}

export class LoginLockedError extends Error {
  readonly retryAfterMs: number
  constructor(retryAfterMs: number) {
    super(LOCKOUT_MESSAGE)
    this.name = "LoginLockedError"
    this.retryAfterMs = retryAfterMs
  }
}

/** Trim + lowercase (NFKC) so case/whitespace variants share one counter. */
export function normalizeEmail(email: string): string {
  return email.normalize("NFKC").trim().toLowerCase()
}

/** Stable, non-reversible-in-practice key for an identifier within a scope. */
export function loginKey(scope: LoginScope, identifier: string): string {
  const digest = createHash("sha256").update(normalizeEmail(identifier)).digest("hex")
  return `${scope}:${digest}`
}

export function memberLoginKey(email: string): string {
  return loginKey("member", email)
}

function hashIp(ip: string | undefined): string | null {
  if (!ip) return null
  return createHash("sha256").update(`ip:${ip}`).digest("hex").slice(0, 16)
}

function buildStatus(failedCount: number, lockedUntilMs: number | null, now: number): LockoutStatus {
  const locked = lockedUntilMs !== null && lockedUntilMs > now
  return {
    locked,
    failedCount,
    attemptsRemaining: locked ? 0 : Math.max(0, MAX_FAILURES - failedCount),
    lockedUntilMs: locked ? lockedUntilMs : null,
    retryAfterMs: locked ? (lockedUntilMs as number) - now : 0,
  }
}

/* ---------------------------------------------------------------- memory fallback */

interface MemoryState {
  failedCount: number
  lockedUntilMs: number | null
  updatedAtMs: number
  blockedCount: number
}

const memoryState = new Map<string, MemoryState>()

export interface MemorySecurityEvent {
  createdAtMs: number
  emailKey: string
  eventType: string
  ipKey: string | null
  detail: string | null
}
const memoryEvents: MemorySecurityEvent[] = []
const MEMORY_EVENT_CAP = 1000

function useMemory(): boolean {
  if (isDatabaseConfigured()) return false
  const vercelEnv = process.env.VERCEL_ENV
  if (vercelEnv === "production" || vercelEnv === "preview") {
    throw new Error("Login lockout requires a configured database on Vercel Preview/Production.")
  }
  return true
}

/** Test helpers (memory path only). */
export function __resetLoginLockoutMemory(): void {
  memoryState.clear()
  memoryEvents.length = 0
}
export function __getMemoryLoginEvents(): readonly MemorySecurityEvent[] {
  return memoryEvents
}

/* ---------------------------------------------------------------- events */

async function logEvent(
  emailKey: string,
  eventType: string,
  now: number,
  ip: string | undefined,
  detail?: string
): Promise<void> {
  const ipKey = hashIp(ip)
  try {
    if (useMemory()) {
      memoryEvents.push({ createdAtMs: now, emailKey, eventType, ipKey, detail: detail ?? null })
      if (memoryEvents.length > MEMORY_EVENT_CAP) memoryEvents.shift()
      return
    }
    await ensureSchema()
    await getSql()`
      INSERT INTO login_security_events (id, created_at_ms, email_key, event_type, ip_key, detail)
      VALUES (${randomUUID()}, ${now}::bigint, ${emailKey}, ${eventType}, ${ipKey}, ${detail ?? null})
    `
  } catch {
    // Audit trail is best-effort; never block or break login on event-write failure.
  }
}

/* ---------------------------------------------------------------- cleanup */

const STATE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000
let lastCleanupAt = 0

async function maybeCleanup(now: number): Promise<void> {
  if (now - lastCleanupAt < 10 * 60 * 1000) return
  lastCleanupAt = now
  try {
    if (useMemory()) {
      for (const [k, v] of memoryState) {
        if (now - v.updatedAtMs > STATE_RETENTION_MS) memoryState.delete(k)
      }
      return
    }
    await ensureSchema()
    const cutoff = now - STATE_RETENTION_MS
    await getSql()`
      DELETE FROM login_attempt_state
      WHERE updated_at_ms < ${cutoff}::bigint
        AND (locked_until_ms IS NULL OR locked_until_ms <= ${now}::bigint)
    `
  } catch {
    // non-fatal
  }
}

/* ---------------------------------------------------------------- core API */

/** Current lock state for a key. Expired locks read as unlocked with a reset counter. */
export async function getLockoutStatus(emailKey: string, opts: LockoutOptions = {}): Promise<LockoutStatus> {
  const now = opts.nowMs ?? Date.now()
  await maybeCleanup(now)

  if (useMemory()) {
    const s = memoryState.get(emailKey)
    if (!s) return buildStatus(0, null, now)
    if (s.lockedUntilMs !== null && s.lockedUntilMs <= now) {
      memoryState.delete(emailKey) // lockout expired -> reset counter
      return buildStatus(0, null, now)
    }
    return buildStatus(s.failedCount, s.lockedUntilMs, now)
  }

  await ensureSchema()
  const db = getSql()
  // Atomically drop an expired lock so the counter restarts at zero.
  await db`
    DELETE FROM login_attempt_state
    WHERE email_key = ${emailKey}
      AND locked_until_ms IS NOT NULL
      AND locked_until_ms <= ${now}::bigint
  `
  const rows = (await db`
    SELECT failed_count, locked_until_ms FROM login_attempt_state WHERE email_key = ${emailKey}
  `) as Array<{ failed_count: number; locked_until_ms: string | number | null }>
  const row = rows[0]
  if (!row) return buildStatus(0, null, now)
  const until = row.locked_until_ms === null ? null : Number(row.locked_until_ms)
  return buildStatus(Number(row.failed_count), until, now)
}

/** Throws LoginLockedError when the key is currently locked. */
export async function assertNotLocked(emailKey: string, opts: LockoutOptions = {}): Promise<LockoutStatus> {
  const status = await getLockoutStatus(emailKey, opts)
  if (status.locked) throw new LoginLockedError(status.retryAfterMs)
  return status
}

/**
 * Record one failed password attempt (single atomic upsert).
 * - Active lock: state is left untouched (lock is NOT extended, counter NOT changed).
 * - Expired lock: counter restarts at 1.
 * - Otherwise: counter + 1; reaching MAX_FAILURES sets locked_until = now + LOCKOUT_MS.
 */
export async function recordFailedAttempt(
  emailKey: string,
  opts: LockoutOptions = {}
): Promise<FailedAttemptResult> {
  const now = opts.nowMs ?? Date.now()
  const lockUntil = now + LOCKOUT_MS

  let failedCount: number
  let lockedUntilMs: number | null
  let blockedCount: number

  if (useMemory()) {
    // Synchronous critical section (no awaits) -> atomic within one process.
    const s = memoryState.get(emailKey)
    if (s && s.lockedUntilMs !== null && s.lockedUntilMs > now) {
      failedCount = s.failedCount
      lockedUntilMs = s.lockedUntilMs
      blockedCount = s.blockedCount + 1
      s.blockedCount = blockedCount
    } else {
      const expired = Boolean(s && s.lockedUntilMs !== null)
      const next = expired || !s ? 1 : s.failedCount + 1
      failedCount = next
      lockedUntilMs = next >= MAX_FAILURES ? lockUntil : null
      blockedCount = 0
      memoryState.set(emailKey, { failedCount, lockedUntilMs, updatedAtMs: now, blockedCount })
    }
  } else {
    await ensureSchema()
    const initialLock = MAX_FAILURES <= 1 ? lockUntil : null
    const rows = (await getSql()`
      INSERT INTO login_attempt_state AS s (email_key, failed_count, locked_until_ms, updated_at_ms, blocked_count)
      VALUES (${emailKey}, 1, ${initialLock}::bigint, ${now}::bigint, 0)
      ON CONFLICT (email_key) DO UPDATE SET
        failed_count = CASE
          WHEN s.locked_until_ms IS NOT NULL AND s.locked_until_ms > ${now}::bigint THEN s.failed_count
          WHEN s.locked_until_ms IS NOT NULL THEN 1
          ELSE s.failed_count + 1
        END,
        locked_until_ms = CASE
          WHEN s.locked_until_ms IS NOT NULL AND s.locked_until_ms > ${now}::bigint THEN s.locked_until_ms
          WHEN s.locked_until_ms IS NOT NULL THEN
            CASE WHEN 1 >= ${MAX_FAILURES}::int THEN ${lockUntil}::bigint ELSE NULL END
          WHEN s.failed_count + 1 >= ${MAX_FAILURES}::int THEN ${lockUntil}::bigint
          ELSE NULL
        END,
        updated_at_ms = CASE
          WHEN s.locked_until_ms IS NOT NULL AND s.locked_until_ms > ${now}::bigint THEN s.updated_at_ms
          ELSE ${now}::bigint
        END,
        blocked_count = CASE
          WHEN s.locked_until_ms IS NOT NULL AND s.locked_until_ms > ${now}::bigint THEN s.blocked_count + 1
          ELSE 0
        END
      RETURNING failed_count, locked_until_ms, blocked_count
    `) as Array<{ failed_count: number; locked_until_ms: string | number | null; blocked_count: number }>
    const row = rows[0]
    blockedCount = Number(row.blocked_count)
    failedCount = Number(row.failed_count)
    lockedUntilMs = row.locked_until_ms === null ? null : Number(row.locked_until_ms)
  }

  const status = buildStatus(failedCount, lockedUntilMs, now)
  // Only the tripping request sees blocked_count = 0 on a locked row (racing later requests increment it).
  const newlyLocked = status.locked && blockedCount === 0

  await logEvent(emailKey, "login_failed", now, opts.ip, `count=${failedCount}`)
  if (newlyLocked) {
    await logEvent(emailKey, "lockout_started", now, opts.ip, `until=${lockedUntilMs}`)
  }
  return { ...status, newlyLocked }
}

/**
 * Reset the counter after a successful login. Never removes an ACTIVE lock
 * (protects against a request that raced past the lock check).
 */
export async function clearAttempts(emailKey: string, opts: LockoutOptions = {}): Promise<void> {
  const now = opts.nowMs ?? Date.now()
  let hadFailures = false

  if (useMemory()) {
    const s = memoryState.get(emailKey)
    if (s && !(s.lockedUntilMs !== null && s.lockedUntilMs > now)) {
      hadFailures = s.failedCount > 0
      memoryState.delete(emailKey)
    }
  } else {
    await ensureSchema()
    const rows = (await getSql()`
      DELETE FROM login_attempt_state
      WHERE email_key = ${emailKey}
        AND (locked_until_ms IS NULL OR locked_until_ms <= ${now}::bigint)
      RETURNING failed_count
    `) as unknown[]
    hadFailures = rows.length > 0
  }

  if (hadFailures) await logEvent(emailKey, "login_success_reset", now, opts.ip)
}

/* ---------------------------------------------------------------- response helpers */

export function failureMessage(base: string, attemptsRemaining: number): string {
  const n = Math.max(0, attemptsRemaining)
  return `${base}. ${n} ${n === 1 ? "attempt" : "attempts"} remaining.`
}

/** JSON body for a locked response. `error` is EXACTLY LOCKOUT_MESSAGE. */
export function lockoutBody(retryAfterMs: number): { error: string; locked: true; retryAfterSeconds: number } {
  return { error: LOCKOUT_MESSAGE, locked: true, retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)) }
}
