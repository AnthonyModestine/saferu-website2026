import { neon, NeonQueryFunction } from "@neondatabase/serverless"

let sql: NeonQueryFunction<false, false> | null = null
let schemaReady = false
let schemaPromise: Promise<void> | null = null

/** True when Neon/Postgres env vars are present (Vercel + local env pull). */
export function isDatabaseConfigured(): boolean {
  return Boolean(getDatabaseUrl())
}

/** Which env var supplies the database URL (safe to expose in admin UI). */
export function getConfiguredDatabaseEnvVar(): string | null {
  if (process.env.SAFERU_DATABASE_URL) return "SAFERU_DATABASE_URL"
  if (process.env.POSTGRES_URL) return "POSTGRES_URL"
  if (process.env.POSTGRES_URL_NON_POOLING) return "POSTGRES_URL_NON_POOLING"
  if (process.env.DATABASE_URL) return "DATABASE_URL"
  if (process.env.NEON_DATABASE_URL) return "NEON_DATABASE_URL"
  return null
}

/**
 * SAFERU_DATABASE_URL is preferred when set. It is owned by us, not by the Neon
 * Marketplace integration, which re-injects stale credentials into the standard
 * POSTGRES_* / DATABASE_* names after a password rotation. Set it on Production;
 * Preview/local fall through to the standard names.
 */
function getDatabaseUrl(): string | undefined {
  return (
    process.env.SAFERU_DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRES_URL_NON_POOLING ||
    process.env.DATABASE_URL ||
    process.env.NEON_DATABASE_URL ||
    undefined
  )
}

export type DatabaseStorageMeta = {
  storage: "postgres" | "file"
  reason?: "missing_env" | "connection_failed"
  envVar?: string | null
}

/** Verify Postgres is configured and reachable (used by admin metrics). */
export async function getDatabaseStorageMeta(): Promise<DatabaseStorageMeta> {
  const envVar = getConfiguredDatabaseEnvVar()
  if (!envVar) {
    return { storage: "file", reason: "missing_env", envVar: null }
  }
  try {
    const db = getSql()
    await db`SELECT 1`
    return { storage: "postgres", envVar }
  } catch (err) {
    console.error("[db] connection check failed:", err)
    return { storage: "file", reason: "connection_failed", envVar }
  }
}

export function getSql(): NeonQueryFunction<false, false> {
  const url = getDatabaseUrl()
  if (!url) {
    throw new Error("Database is not configured. Set SAFERU_DATABASE_URL, POSTGRES_URL or DATABASE_URL.")
  }
  if (!sql) {
    sql = neon(url)
  }
  return sql
}

/** Create members + sessions + cms tables if they do not exist yet. Safe to call repeatedly. */
export async function ensureSchema(): Promise<void> {
  if (schemaReady) return
  if (schemaPromise) return schemaPromise
  schemaPromise = ensureSchemaInner().finally(() => {
    schemaPromise = null
  })
  return schemaPromise
}

async function ensureSchemaInner(): Promise<void> {
  if (schemaReady) return
  const db = getSql()

  try {
  await db`
    CREATE TABLE IF NOT EXISTS free_members (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      agency TEXT,
      password_hash TEXT,
      created_at BIGINT NOT NULL
    )
  `

  await db`ALTER TABLE free_members ADD COLUMN IF NOT EXISTS department_type TEXT`
  await db`ALTER TABLE free_members ADD COLUMN IF NOT EXISTS department_other TEXT`
  await db`ALTER TABLE free_members ADD COLUMN IF NOT EXISTS email_verified_at BIGINT`

  await db`
    CREATE TABLE IF NOT EXISTS member_sessions (
      id TEXT PRIMARY KEY,
      member_id TEXT NOT NULL REFERENCES free_members(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      name TEXT,
      expires_at BIGINT NOT NULL
    )
  `

  await db`
    CREATE TABLE IF NOT EXISTS admin_sessions (
      id TEXT PRIMARY KEY,
      admin_id TEXT NOT NULL,
      email TEXT NOT NULL,
      expires_at BIGINT NOT NULL
    )
  `
  await db`CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires ON admin_sessions (expires_at)`

  await db`
    CREATE TABLE IF NOT EXISTS cms_additions (
      id TEXT PRIMARY KEY DEFAULT 'singleton',
      data JSONB NOT NULL DEFAULT '{}'
    )
  `

  await db`
    CREATE TABLE IF NOT EXISTS content_visibility (
      id TEXT PRIMARY KEY DEFAULT 'singleton',
      unpublished_keys JSONB NOT NULL DEFAULT '[]'
    )
  `

  await db`
    CREATE TABLE IF NOT EXISTS pio_trials (
      email TEXT PRIMARY KEY,
      trial_end_at BIGINT NOT NULL
    )
  `

  await db`
    CREATE TABLE IF NOT EXISTS pio_generations (
      email TEXT PRIMARY KEY,
      data JSONB NOT NULL DEFAULT '{"packs":0}'
    )
  `

  await db`
    CREATE TABLE IF NOT EXISTS generation_sessions (
      id TEXT PRIMARY KEY,
      agency_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      member_email TEXT NOT NULL,
      agency_name TEXT,
      agency_type TEXT,
      member_plan TEXT NOT NULL DEFAULT 'free',
      generation_type TEXT NOT NULL,
      incident_type TEXT,
      investigation_status TEXT,
      created_at BIGINT NOT NULL
    )
  `

  await db`ALTER TABLE generation_sessions ADD COLUMN IF NOT EXISTS department_other TEXT`

  await db`
    CREATE TABLE IF NOT EXISTS generation_actions (
      id TEXT PRIMARY KEY,
      generation_session_id TEXT NOT NULL REFERENCES generation_sessions(id) ON DELETE CASCADE,
      action_type TEXT NOT NULL,
      created_at BIGINT NOT NULL
    )
  `

  await db`
    CREATE TABLE IF NOT EXISTS generation_feedback (
      id TEXT PRIMARY KEY,
      generation_session_id TEXT NOT NULL REFERENCES generation_sessions(id) ON DELETE CASCADE,
      rating TEXT NOT NULL,
      reason TEXT,
      comment TEXT,
      created_at BIGINT NOT NULL
    )
  `

  await db`
    CREATE TABLE IF NOT EXISTS content_events (
      id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      category_id TEXT,
      subcategory_id TEXT,
      article_id TEXT,
      article_title TEXT,
      post_id TEXT,
      post_title TEXT,
      path TEXT,
      member_email TEXT,
      ip TEXT,
      created_at BIGINT NOT NULL
    )
  `

  await db`CREATE INDEX IF NOT EXISTS idx_free_members_email ON free_members (email)`
  await db`CREATE INDEX IF NOT EXISTS idx_member_sessions_expires ON member_sessions (expires_at)`
  await db`CREATE INDEX IF NOT EXISTS idx_gen_sessions_created ON generation_sessions (created_at)`
  await db`CREATE INDEX IF NOT EXISTS idx_gen_sessions_agency ON generation_sessions (agency_id)`
  await db`CREATE INDEX IF NOT EXISTS idx_gen_sessions_email ON generation_sessions (member_email)`
  await db`CREATE INDEX IF NOT EXISTS idx_gen_actions_session ON generation_actions (generation_session_id)`
  await db`CREATE INDEX IF NOT EXISTS idx_gen_actions_created ON generation_actions (created_at)`
  await db`CREATE INDEX IF NOT EXISTS idx_gen_feedback_session ON generation_feedback (generation_session_id)`
  await db`CREATE INDEX IF NOT EXISTS idx_content_events_created ON content_events (created_at)`
  await db`CREATE INDEX IF NOT EXISTS idx_content_events_path ON content_events (path)`
  await db`ALTER TABLE content_events ADD COLUMN IF NOT EXISTS session_id TEXT`
  await db`CREATE INDEX IF NOT EXISTS idx_content_events_session ON content_events (session_id)`

  await db`
    CREATE TABLE IF NOT EXISTS member_feedback (
      id TEXT PRIMARY KEY,
      member_id TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      member_name TEXT,
      agency TEXT,
      department_type TEXT,
      department_other TEXT,
      helpfulness_rating INT NOT NULL,
      helped_with JSONB,
      helped_with_other TEXT,
      testimonial TEXT,
      improvement_feedback TEXT,
      created_at BIGINT NOT NULL
    )
  `
  await db`CREATE INDEX IF NOT EXISTS idx_member_feedback_created ON member_feedback (created_at)`

  await db`
    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      token TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      expires_at BIGINT NOT NULL
    )
  `
  await db`CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_email ON password_reset_tokens (email)`
  await db`CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_expires ON password_reset_tokens (expires_at)`

  await db`
    CREATE TABLE IF NOT EXISTS email_verification_tokens (
      token TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      expires_at BIGINT NOT NULL
    )
  `
  await db`CREATE INDEX IF NOT EXISTS idx_email_verification_tokens_email ON email_verification_tokens (email)`
  await db`CREATE INDEX IF NOT EXISTS idx_email_verification_tokens_expires ON email_verification_tokens (expires_at)`

  await db`
    CREATE TABLE IF NOT EXISTS content_meta (
      id TEXT PRIMARY KEY,
      data JSONB NOT NULL DEFAULT '{}'
    )
  `

  await db`
    CREATE TABLE IF NOT EXISTS content_migration_backups (
      id TEXT PRIMARY KEY,
      created_at BIGINT NOT NULL,
      data JSONB NOT NULL DEFAULT '{}'
    )
  `

  await db`
    CREATE TABLE IF NOT EXISTS media_upload_sessions (
      id TEXT PRIMARY KEY,
      pathname TEXT NOT NULL,
      filename TEXT NOT NULL,
      total_size BIGINT NOT NULL,
      expected_parts INT NOT NULL,
      received_parts INT NOT NULL DEFAULT 0,
      created_at BIGINT NOT NULL,
      expires_at BIGINT NOT NULL
    )
  `

  await db`
    CREATE TABLE IF NOT EXISTS media_upload_parts (
      upload_id TEXT NOT NULL,
      part_index INT NOT NULL,
      data BYTEA NOT NULL,
      PRIMARY KEY (upload_id, part_index)
    )
  `

  await db`
    CREATE TABLE IF NOT EXISTS agency_source_catalogs (
      member_email TEXT PRIMARY KEY,
      agency_name TEXT,
      state TEXT NOT NULL,
      service_area_key TEXT NOT NULL,
      data JSONB NOT NULL DEFAULT '{}',
      updated_at BIGINT NOT NULL
    )
  `
  await db`CREATE INDEX IF NOT EXISTS idx_agency_source_catalogs_updated ON agency_source_catalogs (updated_at)`

  await db`
    CREATE TABLE IF NOT EXISTS agency_recommendation_preferences (
      id TEXT PRIMARY KEY,
      member_id TEXT NOT NULL,
      agency_name TEXT,
      action TEXT NOT NULL,
      opportunity_id TEXT NOT NULL,
      title TEXT,
      category TEXT,
      topic_key TEXT,
      source_label TEXT,
      signals JSONB NOT NULL DEFAULT '[]',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `
  await db`CREATE INDEX IF NOT EXISTS idx_agency_rec_prefs_member ON agency_recommendation_preferences (member_id, created_at DESC)`

  await db`
    CREATE TABLE IF NOT EXISTS agency_settings_profiles (
      member_id TEXT PRIMARY KEY,
      data JSONB NOT NULL DEFAULT '{}',
      updated_at BIGINT NOT NULL
    )
  `

  await db`
    CREATE TABLE IF NOT EXISTS agency_voice_memory (
      member_id TEXT PRIMARY KEY,
      data JSONB NOT NULL DEFAULT '{}',
      updated_at BIGINT NOT NULL
    )
  `

  await db`
    CREATE TABLE IF NOT EXISTS graphic_studio_records (
      graphic_id TEXT PRIMARY KEY,
      user_email TEXT NOT NULL,
      data JSONB NOT NULL DEFAULT '{}',
      saved_at BIGINT,
      updated_at BIGINT NOT NULL
    )
  `
  await db`CREATE INDEX IF NOT EXISTS idx_graphic_studio_user_saved
    ON graphic_studio_records (user_email, saved_at DESC NULLS LAST)`

  await db`
    CREATE TABLE IF NOT EXISTS member_last_logins (
      email TEXT PRIMARY KEY,
      last_login_at BIGINT NOT NULL
    )
  `

  await db`
    CREATE TABLE IF NOT EXISTS stripe_processed_events (
      event_id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      processed_at BIGINT NOT NULL
    )
  `

  await db`
    CREATE TABLE IF NOT EXISTS disabled_members (
      email TEXT PRIMARY KEY,
      disabled_at BIGINT NOT NULL
    )
  `

  await db`
    CREATE TABLE IF NOT EXISTS contact_tickets (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      agency TEXT,
      topic TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at BIGINT NOT NULL,
      replied_at BIGINT,
      read_at BIGINT
    )
  `
  await db`CREATE INDEX IF NOT EXISTS idx_contact_tickets_created ON contact_tickets (created_at DESC)`
  await db`CREATE INDEX IF NOT EXISTS idx_contact_tickets_unread ON contact_tickets (read_at) WHERE read_at IS NULL`

  await db`
    CREATE TABLE IF NOT EXISTS admin_member_alerts (
      member_id TEXT PRIMARY KEY,
      created_at BIGINT NOT NULL,
      seen_at BIGINT
    )
  `
  await db`CREATE INDEX IF NOT EXISTS idx_admin_member_alerts_unseen ON admin_member_alerts (seen_at) WHERE seen_at IS NULL`

  await db`
    CREATE TABLE IF NOT EXISTS pio_token_balances (
      email TEXT PRIMARY KEY,
      month_key TEXT NOT NULL,
      monthly_used INT NOT NULL DEFAULT 0,
      packs INT NOT NULL DEFAULT 0,
      updated_at BIGINT NOT NULL
    )
  `

  await db`
    CREATE TABLE IF NOT EXISTS pio_token_reservations (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      amount INT NOT NULL,
      status TEXT NOT NULL DEFAULT 'held',
      created_at BIGINT NOT NULL
    )
  `
  await db`CREATE INDEX IF NOT EXISTS idx_pio_token_reservations_email ON pio_token_reservations (email, status)`

  // Token usage ledger + reservation enrichment (admin support history)
  await db`
    CREATE TABLE IF NOT EXISTS pio_token_ledger (
      id TEXT PRIMARY KEY,
      created_at BIGINT NOT NULL,
      email TEXT NOT NULL,
      member_id TEXT,
      kind TEXT NOT NULL,
      status TEXT NOT NULL,
      feature TEXT NOT NULL,
      action TEXT NOT NULL,
      description TEXT,
      project_title TEXT,
      tokens_delta INT NOT NULL,
      monthly_consumed INT NOT NULL DEFAULT 0,
      packs_consumed INT NOT NULL DEFAULT 0,
      balance_before INT NOT NULL,
      balance_after INT NOT NULL,
      reservation_id TEXT,
      month_key TEXT NOT NULL
    )
  `
  await db`CREATE INDEX IF NOT EXISTS idx_pio_token_ledger_email_created ON pio_token_ledger (email, created_at DESC)`
  await db`ALTER TABLE pio_token_reservations ADD COLUMN IF NOT EXISTS feature TEXT`
  await db`ALTER TABLE pio_token_reservations ADD COLUMN IF NOT EXISTS action TEXT`
  await db`ALTER TABLE pio_token_reservations ADD COLUMN IF NOT EXISTS description TEXT`
  await db`ALTER TABLE pio_token_reservations ADD COLUMN IF NOT EXISTS member_id TEXT`
  await db`ALTER TABLE pio_token_reservations ADD COLUMN IF NOT EXISTS project_title TEXT`
  await db`ALTER TABLE pio_token_reservations ADD COLUMN IF NOT EXISTS monthly_consumed INT`
  await db`ALTER TABLE pio_token_reservations ADD COLUMN IF NOT EXISTS packs_consumed INT`
  await db`ALTER TABLE pio_token_reservations ADD COLUMN IF NOT EXISTS balance_before INT`
  await db`ALTER TABLE pio_token_reservations ADD COLUMN IF NOT EXISTS balance_after INT`
  await db`ALTER TABLE pio_token_reservations ADD COLUMN IF NOT EXISTS finalized_at BIGINT`

  await db`
    CREATE TABLE IF NOT EXISTS rate_limit_buckets (
      bucket_key TEXT PRIMARY KEY,
      count INT NOT NULL DEFAULT 0,
      reset_at BIGINT NOT NULL
    )
  `
  await db`CREATE INDEX IF NOT EXISTS idx_rate_limit_reset ON rate_limit_buckets (reset_at)`

  // Failed-login lockout (per hashed account key). See lib/login-lockout.ts.
  await db`
    CREATE TABLE IF NOT EXISTS login_attempt_state (
      email_key TEXT PRIMARY KEY,
      failed_count INT NOT NULL DEFAULT 0,
      locked_until_ms BIGINT,
      updated_at_ms BIGINT NOT NULL
    )
  `
  // Counts racing failures that landed while a lock was already active (distinguishes the tripping request).
  await db`ALTER TABLE login_attempt_state ADD COLUMN IF NOT EXISTS blocked_count INT NOT NULL DEFAULT 0`
  await db`CREATE INDEX IF NOT EXISTS idx_login_attempt_state_updated ON login_attempt_state (updated_at_ms)`
  await db`
    CREATE TABLE IF NOT EXISTS login_security_events (
      id TEXT PRIMARY KEY,
      created_at_ms BIGINT NOT NULL,
      email_key TEXT NOT NULL,
      event_type TEXT NOT NULL,
      ip_key TEXT,
      detail TEXT
    )
  `
  await db`CREATE INDEX IF NOT EXISTS idx_login_security_events_key ON login_security_events (email_key, created_at_ms)`

  await db`
    CREATE TABLE IF NOT EXISTS site_page_views (
      id TEXT PRIMARY KEY,
      path TEXT NOT NULL,
      ip TEXT,
      created_at BIGINT NOT NULL
    )
  `
  await db`ALTER TABLE site_page_views ADD COLUMN IF NOT EXISTS city TEXT`
  await db`ALTER TABLE site_page_views ADD COLUMN IF NOT EXISTS country TEXT`
  await db`CREATE INDEX IF NOT EXISTS idx_site_page_views_created ON site_page_views (created_at)`
  await db`CREATE INDEX IF NOT EXISTS idx_site_page_views_ip ON site_page_views (ip, created_at)`
  await db`
    CREATE TABLE IF NOT EXISTS site_ip_locations (
      ip TEXT PRIMARY KEY,
      city TEXT,
      country TEXT,
      found BOOLEAN NOT NULL DEFAULT FALSE,
      looked_up_at BIGINT NOT NULL
    )
  `

  await db`
    CREATE TABLE IF NOT EXISTS weekly_campaign_batches (
      id TEXT PRIMARY KEY,
      payload JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `
  await db`
    CREATE TABLE IF NOT EXISTS weekly_campaign_automation (
      id TEXT PRIMARY KEY,
      payload JSONB NOT NULL,
      lock_token TEXT,
      lock_expires_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `

  await db`
    CREATE TABLE IF NOT EXISTS admin_contacts (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      name TEXT,
      agency TEXT,
      notes TEXT,
      source TEXT NOT NULL DEFAULT 'csv',
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL
    )
  `
  await db`CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_contacts_email ON admin_contacts (email)`
  await db`CREATE INDEX IF NOT EXISTS idx_admin_contacts_created ON admin_contacts (created_at DESC)`

  await db`
    CREATE TABLE IF NOT EXISTS admin_outreach_sends (
      id TEXT PRIMARY KEY,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      send_all BOOLEAN NOT NULL DEFAULT FALSE,
      contact_ids TEXT NOT NULL DEFAULT '[]',
      send_at BIGINT NOT NULL,
      status TEXT NOT NULL DEFAULT 'scheduled',
      created_at BIGINT NOT NULL,
      started_at BIGINT,
      sent_at BIGINT,
      sent_count INT NOT NULL DEFAULT 0,
      failed_count INT NOT NULL DEFAULT 0,
      error TEXT
    )
  `
  await db`CREATE INDEX IF NOT EXISTS idx_admin_outreach_due ON admin_outreach_sends (status, send_at)`

  await db`
    CREATE TABLE IF NOT EXISTS library_graphics (
      asset_id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      title TEXT,
      description TEXT,
      alt_text TEXT,
      category TEXT NOT NULL,
      categories JSONB NOT NULL DEFAULT '[]',
      tags JSONB NOT NULL DEFAULT '[]',
      source_pages JSONB NOT NULL DEFAULT '[]',
      source_url TEXT,
      sha256 TEXT NOT NULL,
      bytes BIGINT NOT NULL,
      content_type TEXT,
      blob_url_original TEXT NOT NULL,
      blob_url_preview TEXT,
      classification TEXT,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL
    )
  `
  await db`CREATE UNIQUE INDEX IF NOT EXISTS idx_library_graphics_sha256_asset
    ON library_graphics (sha256, asset_id)`
  await db`CREATE INDEX IF NOT EXISTS idx_library_graphics_category ON library_graphics (category)`
  await db`CREATE INDEX IF NOT EXISTS idx_library_graphics_title ON library_graphics (title)`

  schemaReady = true
  } catch (err) {
    // Concurrent CREATE TABLE IF NOT EXISTS can race on pg_type in Neon serverless.
    const code = (err as { code?: string } | null)?.code
    const detail = String((err as { detail?: string } | null)?.detail || "")
    if (code === "23505" && detail.includes("library_graphics")) {
      schemaReady = true
      return
    }
    throw err
  }
}
