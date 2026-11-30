import assert from "node:assert/strict"
import { afterEach, beforeEach, describe, it } from "node:test"

const KEYS = ["SAFERU_DATABASE_URL", "POSTGRES_URL", "POSTGRES_URL_NON_POOLING", "DATABASE_URL", "NEON_DATABASE_URL"] as const

describe("database env precedence", () => {
  const saved: Record<string, string | undefined> = {}
  beforeEach(() => {
    for (const k of KEYS) {
      saved[k] = process.env[k]
      delete process.env[k]
    }
  })
  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k]
      else process.env[k] = saved[k]
    }
  })

  it("prefers SAFERU_DATABASE_URL over integration-managed names", async () => {
    const { getConfiguredDatabaseEnvVar } = await import("./db")
    process.env.POSTGRES_URL = "postgres://stale"
    process.env.DATABASE_URL = "postgres://stale"
    process.env.SAFERU_DATABASE_URL = "postgres://owned"
    assert.equal(getConfiguredDatabaseEnvVar(), "SAFERU_DATABASE_URL")
  })

  it("keeps the existing fallback order when SAFERU_DATABASE_URL is unset", async () => {
    const { getConfiguredDatabaseEnvVar } = await import("./db")
    assert.equal(getConfiguredDatabaseEnvVar(), null)
    process.env.NEON_DATABASE_URL = "postgres://x"
    assert.equal(getConfiguredDatabaseEnvVar(), "NEON_DATABASE_URL")
    process.env.DATABASE_URL = "postgres://x"
    assert.equal(getConfiguredDatabaseEnvVar(), "DATABASE_URL")
    process.env.POSTGRES_URL_NON_POOLING = "postgres://x"
    assert.equal(getConfiguredDatabaseEnvVar(), "POSTGRES_URL_NON_POOLING")
    process.env.POSTGRES_URL = "postgres://x"
    assert.equal(getConfiguredDatabaseEnvVar(), "POSTGRES_URL")
  })

  it("treats an empty SAFERU_DATABASE_URL as unset", async () => {
    const { getConfiguredDatabaseEnvVar } = await import("./db")
    process.env.SAFERU_DATABASE_URL = ""
    process.env.POSTGRES_URL = "postgres://x"
    assert.equal(getConfiguredDatabaseEnvVar(), "POSTGRES_URL")
  })
})
