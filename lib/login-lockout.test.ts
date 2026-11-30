import assert from "node:assert/strict"
import { describe, it, before, after, beforeEach } from "node:test"
import { mkdtempSync, rmSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { randomUUID } from "node:crypto"
import { fileURLToPath } from "node:url"
import {
  LOCKOUT_MESSAGE,
  LOCKOUT_MS,
  MAX_FAILURES,
  LoginLockedError,
  __getMemoryLoginEvents,
  __resetLoginLockoutMemory,
  assertNotLocked,
  clearAttempts,
  failureMessage,
  getLockoutStatus,
  loginKey,
  lockoutBody,
  memberLoginKey,
  normalizeEmail,
  recordFailedAttempt,
} from "./login-lockout"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const T0 = 1_800_000_000_000
const DB_ENV_KEYS = ["SAFERU_DATABASE_URL", "POSTGRES_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING", "NEON_DATABASE_URL"] as const

function snapshotEnv() {
  const saved: Record<string, string | undefined> = { VERCEL_ENV: process.env.VERCEL_ENV }
  for (const k of DB_ENV_KEYS) saved[k] = process.env[k]
  return saved
}
function restoreEnv(saved: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
}

/**
 * Shared behavior suite. "memory" always runs (no DB env). "neon" runs only when
 * LOGIN_LOCKOUT_TEST_DB_URL is explicitly provided (use a Preview/dev branch, NEVER production).
 */
function lockoutSuite(mode: "memory" | "neon") {
  describe(`login lockout (${mode})`, () => {
    let saved: Record<string, string | undefined>
    let key: string

    before(() => {
      saved = snapshotEnv()
      for (const k of DB_ENV_KEYS) delete process.env[k]
      delete process.env.VERCEL_ENV
      if (mode === "neon") process.env.POSTGRES_URL = process.env.LOGIN_LOCKOUT_TEST_DB_URL
    })
    after(async () => {
      if (mode === "neon") {
        const { getSql } = await import("./db")
        await getSql()`DELETE FROM login_attempt_state WHERE email_key LIKE 'member:test-%'`
        await getSql()`DELETE FROM login_security_events WHERE email_key LIKE 'member:test-%'`
      }
      restoreEnv(saved)
    })
    beforeEach(() => {
      __resetLoginLockoutMemory()
      // Unique key per test so the shared Neon table never collides.
      key = mode === "neon" ? `member:test-${randomUUID()}` : memberLoginKey(`user-${randomUUID()}@example.com`)
    })

    async function failN(n: number, nowMs: number) {
      let last = await recordFailedAttempt(key, { nowMs })
      for (let i = 1; i < n; i++) last = await recordFailedAttempt(key, { nowMs })
      return last
    }

    it("constants: 3 failures, 15 minutes", () => {
      assert.equal(MAX_FAILURES, 3)
      assert.equal(LOCKOUT_MS, 15 * 60 * 1000)
    })

    it("1+2) counts failures and locks on the 3rd for 15 minutes", async () => {
      const r1 = await recordFailedAttempt(key, { nowMs: T0 })
      assert.equal(r1.locked, false)
      assert.equal(r1.attemptsRemaining, 2)
      const r2 = await recordFailedAttempt(key, { nowMs: T0 + 1000 })
      assert.equal(r2.locked, false)
      assert.equal(r2.attemptsRemaining, 1)
      const r3 = await recordFailedAttempt(key, { nowMs: T0 + 2000 })
      assert.equal(r3.locked, true)
      assert.equal(r3.newlyLocked, true)
      assert.equal(r3.attemptsRemaining, 0)
      assert.equal(r3.lockedUntilMs, T0 + 2000 + LOCKOUT_MS)
      assert.equal(r3.retryAfterMs, LOCKOUT_MS)
    })

    it("3) auto-unlocks exactly at 15 minutes and the counter resets", async () => {
      await failN(3, T0)
      const justBefore = await getLockoutStatus(key, { nowMs: T0 + LOCKOUT_MS - 1 })
      assert.equal(justBefore.locked, true)
      const at = await getLockoutStatus(key, { nowMs: T0 + LOCKOUT_MS })
      assert.equal(at.locked, false)
      assert.equal(at.failedCount, 0)
      assert.equal(at.attemptsRemaining, MAX_FAILURES)
      // After expiry the next failure is attempt #1 again.
      const next = await recordFailedAttempt(key, { nowMs: T0 + LOCKOUT_MS + 5 })
      assert.equal(next.locked, false)
      assert.equal(next.failedCount, 1)
      assert.equal(next.attemptsRemaining, 2)
    })

    it("3b) a failure arriving right after expiry (no status check) restarts at 1, not 4", async () => {
      await failN(3, T0)
      const r = await recordFailedAttempt(key, { nowMs: T0 + LOCKOUT_MS + 1 })
      assert.equal(r.failedCount, 1)
      assert.equal(r.locked, false)
    })

    it("3c) successful login resets the counter", async () => {
      await failN(2, T0)
      await clearAttempts(key, { nowMs: T0 + 10 })
      const s = await getLockoutStatus(key, { nowMs: T0 + 20 })
      assert.equal(s.failedCount, 0)
      const r = await recordFailedAttempt(key, { nowMs: T0 + 30 })
      assert.equal(r.attemptsRemaining, 2)
    })

    it("4) attempts during lockout do NOT extend the lockout or change the counter", async () => {
      const tripped = await failN(3, T0)
      const until = tripped.lockedUntilMs
      for (const dt of [1_000, 60_000, 5 * 60_000, LOCKOUT_MS - 1]) {
        const r = await recordFailedAttempt(key, { nowMs: T0 + dt })
        assert.equal(r.locked, true)
        assert.equal(r.newlyLocked, false)
        assert.equal(r.lockedUntilMs, until)
        assert.equal(r.failedCount, MAX_FAILURES)
      }
      const s = await getLockoutStatus(key, { nowMs: T0 + LOCKOUT_MS })
      assert.equal(s.locked, false, "must unlock at original deadline")
    })

    it("4b) clearAttempts never removes an ACTIVE lock", async () => {
      await failN(3, T0)
      await clearAttempts(key, { nowMs: T0 + 1000 })
      const s = await getLockoutStatus(key, { nowMs: T0 + 2000 })
      assert.equal(s.locked, true)
    })

    it("assertNotLocked throws LoginLockedError with the exact message while locked", async () => {
      await failN(3, T0)
      await assert.rejects(
        () => assertNotLocked(key, { nowMs: T0 + 1000 }),
        (err: unknown) => {
          assert.ok(err instanceof LoginLockedError)
          assert.equal(err.message, LOCKOUT_MESSAGE)
          assert.equal(err.retryAfterMs, LOCKOUT_MS - 1000)
          return true
        }
      )
      await assertNotLocked(key, { nowMs: T0 + LOCKOUT_MS }) // unlocked, no throw
    })

    it("6) concurrent failures are atomic: exactly one request trips the lock", async () => {
      const results = await Promise.all(
        Array.from({ length: 12 }, () => recordFailedAttempt(key, { nowMs: T0 }))
      )
      assert.equal(results.filter((r) => r.newlyLocked).length, 1)
      assert.equal(results.filter((r) => !r.locked).length, MAX_FAILURES - 1)
      const deadlines = new Set(results.filter((r) => r.locked).map((r) => r.lockedUntilMs))
      assert.equal(deadlines.size, 1)
      const s = await getLockoutStatus(key, { nowMs: T0 + 1 })
      assert.equal(s.failedCount, MAX_FAILURES)
      assert.equal(s.lockedUntilMs, T0 + LOCKOUT_MS)
    })

    it("13) security events never contain raw email, IP, or password material", async () => {
      const email = `Secret.User-${randomUUID()}@Example.com`
      const k = memberLoginKey(email)
      await recordFailedAttempt(k, { nowMs: T0, ip: "203.0.113.9" })
      await recordFailedAttempt(k, { nowMs: T0 + 1, ip: "203.0.113.9" })
      await recordFailedAttempt(k, { nowMs: T0 + 2, ip: "203.0.113.9" })
      if (mode === "memory") {
        const events = __getMemoryLoginEvents()
        const types = events.map((e) => e.eventType)
        assert.deepEqual(types, ["login_failed", "login_failed", "login_failed", "lockout_started"])
        const blob = JSON.stringify(events).toLowerCase()
        assert.ok(!blob.includes("secret.user"))
        assert.ok(!blob.includes("203.0.113.9"))
        assert.ok(events.every((e) => e.ipKey && e.ipKey.length === 16))
      }
    })
  })
}

lockoutSuite("memory")
if (process.env.LOGIN_LOCKOUT_TEST_DB_URL) lockoutSuite("neon")

describe("login lockout (pure helpers + policy)", () => {
  it("7) normalizeEmail: case and whitespace variants share one key", () => {
    assert.equal(normalizeEmail("  Foo@Example.COM "), "foo@example.com")
    assert.equal(memberLoginKey("Foo@Example.com"), memberLoginKey("  foo@example.COM"))
    assert.ok(!memberLoginKey("foo@example.com").includes("foo@example.com"))
  })

  it("12) member and admin scopes never share a counter", () => {
    assert.notEqual(loginKey("member", "same"), loginKey("admin", "same"))
    assert.ok(loginKey("admin", "x").startsWith("admin:"))
  })

  it("8) remaining-attempts message is identical in shape for any account", () => {
    assert.equal(failureMessage("Invalid email or password", 2), "Invalid email or password. 2 attempts remaining.")
    assert.equal(failureMessage("Invalid email or password", 1), "Invalid email or password. 1 attempt remaining.")
  })

  it("9) lockout message is EXACT", () => {
    assert.equal(
      LOCKOUT_MESSAGE,
      "For your security, sign-in is temporarily unavailable after multiple unsuccessful attempts. Please try again in 15 minutes."
    )
    const body = lockoutBody(14 * 60 * 1000 + 200)
    assert.equal(body.error, LOCKOUT_MESSAGE)
    assert.equal(body.retryAfterSeconds, 841)
    assert.equal(lockoutBody(0).retryAfterSeconds, 1)
  })

  it("7b) dummy verify always fails but performs a real scrypt", async () => {
    const { verifyDummyPassword } = await import("./dummy-password")
    const started = Date.now()
    assert.equal(await verifyDummyPassword("anything"), false)
    assert.ok(Date.now() - started >= 1, "should take measurable scrypt time")
  })

  it("5) memory fallback is refused on Vercel Preview/Production without a DB (fail closed)", async () => {
    const saved = snapshotEnv()
    try {
      for (const k of DB_ENV_KEYS) delete process.env[k]
      for (const env of ["preview", "production"]) {
        process.env.VERCEL_ENV = env
        await assert.rejects(() => getLockoutStatus(memberLoginKey("x@example.com")), /requires a configured database/)
        await assert.rejects(() => recordFailedAttempt(memberLoginKey("x@example.com")), /requires a configured database/)
      }
    } finally {
      restoreEnv(saved)
    }
  })

  it("5b) durable storage is Neon (no localStorage/cookies in lockout module); schema declared", () => {
    const lib = readFileSync(path.join(ROOT, "lib/login-lockout.ts"), "utf-8")
    assert.ok(!/localStorage|document\.cookie|cookies\(\)/.test(lib))
    assert.match(lib, /INSERT INTO login_attempt_state AS s[\s\S]*ON CONFLICT \(email_key\) DO UPDATE/)
    const db = readFileSync(path.join(ROOT, "lib/db.ts"), "utf-8")
    assert.match(db, /CREATE TABLE IF NOT EXISTS login_attempt_state/)
    assert.match(db, /CREATE TABLE IF NOT EXISTS login_security_events/)
  })

  it("10/11/12) route wiring: forgot-password untouched; IP limit kept; admin + member use lockout", () => {
    const forgot = readFileSync(path.join(ROOT, "app/api/members/forgot-password/route.ts"), "utf-8")
    assert.ok(!forgot.includes("login-lockout"), "forgot-password must not be gated by lockout")
    assert.match(forgot, /checkAuthRateLimit\(`forgot-password:/)

    const member = readFileSync(path.join(ROOT, "app/api/members/login/route.ts"), "utf-8")
    const admin = readFileSync(path.join(ROOT, "app/api/admin/login/route.ts"), "utf-8")
    assert.match(member, /checkAuthRateLimit\(`member-login:/)
    assert.match(admin, /checkAuthRateLimit\(`admin-login:/)
    for (const src of [member, admin]) {
      assert.ok(src.includes("getLockoutStatus"))
      assert.ok(src.includes("recordFailedAttempt"))
      assert.ok(src.includes("clearAttempts"))
    }
    // Lockout is checked before password work.
    assert.ok(member.indexOf("getLockoutStatus") < member.indexOf("verifyPassword("))

    const signIn = readFileSync(path.join(ROOT, "app/sign-in/page.tsx"), "utf-8")
    assert.match(signIn, /href="\/forgot-password"/)
    assert.ok(!/localStorage|lockout/i.test(signIn), "no client-side lockout enforcement")
  })
})

describe("login routes (memory store, file members)", () => {
  let prevCwd: string
  let dir: string
  let saved: Record<string, string | undefined>
  const email = `known-${randomUUID()}@example.com`
  const PASSWORD = "Correct-horse-1"

  before(async () => {
    saved = snapshotEnv()
    for (const k of DB_ENV_KEYS) delete process.env[k]
    delete process.env.VERCEL_ENV
    delete process.env.ADMIN_PASSWORD_HASH
    dir = mkdtempSync(path.join(tmpdir(), "saferu-login-lockout-"))
    prevCwd = process.cwd()
    process.chdir(dir)
    __resetLoginLockoutMemory()
    const { addFreeMember } = await import("./members-store")
    const res = await addFreeMember({ email, name: "Known", departmentType: "other", departmentOther: "x", password: PASSWORD })
    assert.ok("id" in res)
  })
  after(() => {
    process.chdir(prevCwd)
    rmSync(dir, { recursive: true, force: true })
    restoreEnv(saved)
  })

  function req(url: string, body: unknown, ip: string) {
    return new Request(`http://localhost${url}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify(body),
    })
  }

  it("member login: identical responses for known vs unknown, lock on 3rd, correct password rejected while locked", async () => {
    const { POST } = await import("../app/api/members/login/route")
    const unknown = `nobody-${randomUUID()}@example.com`
    const out: Record<string, Array<{ status: number; body: Record<string, unknown> }>> = { known: [], unknown: [] }

    for (const [label, addr] of [["known", email], ["unknown", unknown]] as const) {
      for (let i = 0; i < 3; i++) {
        const res = await POST(req("/api/members/login", { email: addr, password: "wrong-pass" }, `10.0.0.${label === "known" ? 1 : 2}`))
        out[label].push({ status: res.status, body: await res.json() })
      }
    }
    for (const label of ["known", "unknown"]) {
      const r = out[label]
      assert.equal(r[0].status, 401)
      assert.equal(r[0].body.error, "Invalid email or password. 2 attempts remaining.")
      assert.equal(r[1].body.error, "Invalid email or password. 1 attempt remaining.")
      assert.equal(r[2].status, 429)
      assert.equal(r[2].body.error, LOCKOUT_MESSAGE)
    }
    assert.deepEqual(
      out.known.map((r) => [r.status, r.body.error]),
      out.unknown.map((r) => [r.status, r.body.error])
    )

    // Correct password during lockout is still refused with the lockout message.
    const locked = await POST(req("/api/members/login", { email: email.toUpperCase(), password: PASSWORD }, "10.0.0.3"))
    assert.equal(locked.status, 429)
    assert.equal(((await locked.json()) as { error: string }).error, LOCKOUT_MESSAGE)
    assert.ok(locked.headers.get("Retry-After"))
  })

  it("admin login: counter shared across rotating identifiers; exact lockout message", async () => {
    const { POST } = await import("../app/api/admin/login/route")
    const msgs: string[] = []
    for (const id of ["a1", "A2", "a3", "a1"]) {
      const res = await POST(req("/api/admin/login", { identifier: id, password: "nope" }, "10.0.1.1"))
      msgs.push(((await res.json()) as { error: string }).error)
    }
    assert.equal(msgs[0], "Invalid username or password. 2 attempts remaining.")
    assert.equal(msgs[1], "Invalid username or password. 1 attempt remaining.")
    assert.equal(msgs[2], LOCKOUT_MESSAGE)
    assert.equal(msgs[3], LOCKOUT_MESSAGE)
  })

  it("11) IP rate limit still applies", async () => {
    const { checkAuthRateLimit } = await import("./auth-rate-limit")
    const ipKey = `test-${randomUUID()}`
    for (let i = 0; i < 3; i++) assert.equal(await checkAuthRateLimit(ipKey, 3, 60_000), true)
    assert.equal(await checkAuthRateLimit(ipKey, 3, 60_000), false)
  })
})
