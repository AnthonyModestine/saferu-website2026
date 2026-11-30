# SaferU Production Release Plan: Press Center RC (login lockout + release prep)

Status: **PLAN ONLY. Nothing here has been run against Production.** Commercial testing is paused. Originally written 2026-11-29 after the Press Center audit (`PRESS_CENTER_AUDIT_REPORT.md`, sections 14-17); revised 2026-11-29 (evening) for the login-lockout RC; **Neon Launch upgrade applied 2026-11-29 ~19:40 ET** (see section 0A).

| | |
|---|---|
| Release candidate (code) | commit `1a4a7d957bacb087aa843cc58c5a426848df29bd` (`1a4a7d9`) on `staging/ai-lean-v2` = `917e849` (Press Center hardening) + `47f4456` (audit report/plan) + **login lockout and release prep**. Later commits may include documentation and the Press Center entitlement harden (`press-center-entitlement`); confirm with `git log 1a4a7d9..HEAD --oneline` and `git diff 1a4a7d9 HEAD --stat` before deploying |
| Verified on Preview | `dpl_yohnfhoetgobcq6tQufiaUGEnBvt` (ac845cc, entitlement fix; supersedes `dpl_DixJ5Yks9AqaJtqpJRJ3yHqNTMQN` from 1a4a7d9), alias `saferu-commercial-validation.vercel.app`, Neon hostHash `884539a08487` (confirmed on this deployment), Stripe **test** mode (SaferU Commercial Testing sandbox `acct_1UfQv6R5oqndPapk`). Built from a clean clone of `ac845cc` on branch `staging/ai-lean-v2`. Login lockout (`PRESS_CENTER_AUDIT_REPORT.md` section 18.2), a paid test-mode `$20` pack purchase and an AI call on the purchased tokens (section 18.5) verified live. After any Preview redeploy, confirm hostHash via step 5b before trusting results |
| Superseded RC | `917e849` / `dpl_5tLTiYtcGD2R1Bnw8oEWNo8pEMWL` (no login lockout). Do not ship it |
| Currently in Production | `dpl_5iEpoVmnKBQyX4JZRx32dFN3XtWq` (saferu.com, www, saferu-backend.vercel.app), built by CLI from `c7fa0b6` + a dirty tree at 14:09 ET 2026-11-28. Not reproducible from git |
| Production Neon hostHash | `d9e5e04eb3dd` (never use this value in a Preview deploy; the QA routes refuse it) |
| Neon project | **`neon-red-flame` / `flat-moon-28798815`** — Vercel Marketplace resource for `saferu-backend` **and** `saferu-website2026` (Production + Preview). Plan upgraded **Free → Launch (`launch_v3`)** on 2026-11-29. No connection-string or Vercel env changes |
| Production DB changes | **Additive and idempotent** (section 3), including the two new login-security tables. No column or table is dropped or retyped |

## 0A. Neon Launch upgrade (2026-11-29) — completed

**Pricing confirmed before upgrade (Neon docs):** Launch is pay-as-you-go with **no monthly minimum**; compute **$0.106/CU-hour**; storage **$0.35/GB-month**; **500 GB** public network transfer included then **$0.10/GB**; spending notifications supported; invoices under $0.50 not collected.

**What changed:** Vercel Marketplace installation billing plan `free_v3` → `launch_v3` for resource `neon-red-flame` (`store_Y3gu9C5JkEAfOAYV`, installation `icfg_LlBvBdGugxZcvp7E0F09nOnJ`). Same project ID `flat-moon-28798815`. No new Neon project, no migration, no connection-string or env-var edits.

**Post-upgrade checks:** Production login returns normal 401 for bad credentials; Preview (RC deploy) returns lockout-aware 401 with `attemptsRemaining`; no DB/quota 5xx in recent Production logs. Transfer restriction treated as lifted once Launch is active and DB queries succeed.

**Owner follow-ups (monitoring):** In [Neon Console → Billing](https://console.neon.tech) set spending notifications; on project Overview record compute / storage / network transfer for the current period. Vercel `integration-resource create-threshold` is **not** supported for this Neon resource (not prepayment-based).

## 0B. Database credential incident and permanent safeguard (2026-11-29)

**Root cause:** after the Production Neon password was rotated, the Neon Marketplace integration re-injected the stale (pre-rotation) credentials into the standard `POSTGRES_URL` / `POSTGRES_*` / `DATABASE_URL` variables, overriding the corrected values. Production then failed to authenticate to the database.

**Permanent safeguard:** `lib/db.ts` (the only place a connection is created: `getSql()`; `getConfiguredDatabaseEnvVar()` reports the same choice) now prefers `SAFERU_DATABASE_URL`, a variable the integration does not own. If it is unset, the previous order applies unchanged, so Preview and local behave exactly as before.

**Rules:**
1. Before every Production deploy, confirm `SAFERU_DATABASE_URL` is set on the Production scope and resolves to hostHash `d9e5e04eb3dd` (names and hashes only; never print the URL). It is set on Production as of 2026-11-29.
2. Do not set it on Preview. Preview stays on the Preview Neon database (hostHash `884539a08487`) through its existing `POSTGRES_URL`/`DATABASE_URL`.
3. Long-term: whenever a Neon password is rotated, also resync the integration's credentials (and update `SAFERU_DATABASE_URL`) so the standard variables are not left stale. Do not disconnect the integration.

## 0. Rules for the release

1. Deploy **a commit**, never a working tree. Push the RC commit (and any docs-only commit after it) to GitHub first so the deployment carries real git metadata.
2. Deploy from a clean clone whose `origin` is the real GitHub URL (a git worktree or a local-path clone gets no git metadata from the Vercel CLI). **Check the clone out on the named branch (`git checkout -B staging/ai-lean-v2 <sha>`), not a detached HEAD.** On 2026-11-29 a Preview deploy built from a detached HEAD (git ref `HEAD`) connected to a *different, empty* Neon database (hostHash `cf09a2e471b5`) than the validated Preview one (`884539a08487`); the same commit deployed from the branch used the right one. The Preview database appears to follow the git branch (the cause is not confirmed; likely Neon/Vercel preview branching or a branch-scoped override), so a wrong ref means a wrong database. After every Preview deploy, confirm the hostHash before testing (section 4, step 5b). Production-target deploys use Production-scoped variables and should not be affected, but the cause is unconfirmed: verify the build shows the expected branch and SHA before `vercel --prod`, and run the 5.1 checks.
3. Low-traffic window, one person watching logs, rollback decision made in advance (section 7).
4. No pricing, plan or Stripe catalog change in this release.
5. The unstaged site/SEO/content-migration work (about, categories, sitemap, library graphics, Squarespace migration, `scripts/squarespace-graphics-migration/*`) is **not** part of this release. It needs its own plan; do not bundle it.
6. **Never test the lockout on a real customer, on `a@saferu.com`, or on the admin account.** Use a throwaway member created for the window (section 5.1, check 3b) and clear the lock afterwards (section 7.2).

## 1. Pre-release checklist (all must be "done" before the window)

| ID | Item | Owner | Done |
|---|---|---|---|
| P-1 | **Neon backup** of Production (named branch + recorded PITR timestamp) immediately before deploy, following **section 2A** exactly. Record branch name, timestamp and the verification result in section 9 | owner | [ ] |
| P-2 | **Export tables** (belt and braces, `pg_dump --data-only`, section 2A step 7) for `pio_token_balances`, `pio_token_reservations`, `free_members`, `member_sessions`, `stripe_processed_events`, `graphic_studio_records`. Store outside the repo, encrypted; they contain member emails and password hashes | owner | [ ] |
| P-3 | **Read-only B-1 sizing queries** on Production Neon (section 3A). No writes. Compare with Stripe one-time pack payments for `generations-*` and decide: leave inflated packs as goodwill, or apply labeled admin adjustments. **The deploy does not repair existing inflation** | owner | [ ] |
| P-4 | **Production env verification** in the Vercel dashboard (names and modes only, do not paste values): section 2 | owner | [ ] |
| P-5 | **Stripe live** (section 2B): active webhook `https://saferu-backend.vercel.app/api/webhooks/stripe`; obsolete saferu.com webhook disabled; portal usable; no Payment Links / Pricing Tables; legacy $30 product has zero active subscriptions. Do **not** recreate/rotate endpoints. Signing secret equals Production `STRIPE_WEBHOOK_SECRET`; `STRIPE_SECRET_KEY` is `sk_live_` | owner | [x] **owner-verified 2026-11-29** (see 2B) |
| P-6 | Confirm **Preview env vars are not reused**: Preview uses the isolated Neon (`884539a08487`), Stripe test mode (`pk_test_`/`sk_test_`), and `SAFERU_COMMERCIAL_VALIDATION`. Production must not have `SAFERU_COMMERCIAL_VALIDATION` set | owner | [ ] |
| P-7 | Run once more on the exact commit: `npm run test:login-security` (21), `npm run test:commercial` (86, includes lockout), `test:press-center`, `test:press-dates`, `test:graphic-studio`, and `next build` | agent/owner | [ ] |
| P-8 | Decide support stance for members affected by Production defects #1, #2, #5 (blank or useless charged output). Goodwill refunds are an **owner decision**; none were made | owner | [ ] |
| P-9 | **Repo hygiene:** `data/admin-users.json`, `free-members.json`, `member-sessions.json` are tracked in git (admin password hashes, member data). Move admins to `ADMIN_PASSWORD_HASH` + DB or env, rotate the admin password, `git rm --cached` the files, add `data/admin-users.json` to `.vercelignore`. Not blocking the RC, but do it before the repo is shared more widely | owner | [ ] |
| P-10 | Remove `SAFERU_CONTENT_CUTOVER_SECRET` from Production once cutover work is complete | owner | [ ] |
| P-11 | Tell shared-computer agencies (optional) that history now lives per member in the browser: **old, pre-release history stored under the unscoped key is no longer shown automatically**; the member sees an import or discard prompt (`legacy-local-data-notice`) | owner | [ ] |
| **Login security (new)** | | | |
| P-12 | **DB role can create tables.** The Production database role behind `POSTGRES_URL` must be allowed `CREATE TABLE` / `CREATE INDEX` / `ALTER TABLE ADD COLUMN` (the app already does this for `pio_token_ledger`, `stripe_processed_events`, etc., so it is normally true). Lockout **fails closed**: if `login_attempt_state` cannot be created or written, wrong-password attempts and the post-login counter reset return a generic 500 instead of a 401/session. Verify by running the section 3 DDL once as the app role on the backup branch (section 2A step 6) | owner | [ ] |
| P-13 | `SAFERU_DATABASE_URL` (preferred, section 0B) and `POSTGRES_URL`/`DATABASE_URL` are set on **Production**. With no database on Vercel Preview/Production the lockout module throws on purpose; it never falls back to in-memory there. (Local dev and unit tests use the in-memory fallback.) | owner | [ ] |
| P-14 | **Support runbook** for "I am locked out": the lock is 15 minutes, fixed, never extended; members can simply wait. If support must clear it sooner, use the owner-approved SQL in section 7.2. Support must **not** tell a locked-out person whether an account exists (the lock message is identical for unknown emails) | owner | [ ] |
| P-15 | **Lockout-DoS trade-off (kept 3 attempts / 15 min fixed):** anyone who knows an email can block *password* sign-in for 15 minutes. **In this RC:** per-IP limiter (15/15 min member, 10/15 min admin); attempts during lock do not extend the window; forgot-password/reset remains available; existing sessions and Stripe access unaffected; security events recorded for monitoring (section 6.1). **Recommended follow-ups (not blocking):** CAPTCHA after 2 failures or on lock; edge bot protection (e.g. Vercel Attack Challenge / WAF); alert on >10 `lockout_started`/hour or one IP locking ≥3 accounts; optional admin unlock tooling. Owner accepts P-15 for this release | owner | [ ] |
| P-17 | **Entitlement:** paid Press Center requires a *qualifying* SaferU subscription (`pio-tool-monthly` / `pio-tool-annual` metadata, or $99/mo / $999/yr amount match) — not any Stripe sub. Legacy $30 and unrelated plans do not unlock access | agent | [x] |
| P-16 | **Admin lock:** the bootstrap admin (`ADMIN_PASSWORD_HASH`, no `admin-users.json` rows) uses one shared counter for all identifiers; named admins use one counter per admin id (username, email and email-local-part share it). Make sure a second admin path exists (another admin user, or Vercel env change plus redeploy) in case the only admin is locked at a bad moment | owner | [ ] |

## 2. Environment (Production), names only

Must exist and be correct (Production scope, not Preview):

| Variable | Requirement |
|---|---|
| `SAFERU_DATABASE_URL` | **Preferred by `lib/db.ts` when set.** Production Neon only (hostHash `d9e5e04eb3dd`). Owned by us, not by the Neon Marketplace integration. **Must be set before every Production deploy** (section 0B). Not needed on Preview/local |
| `POSTGRES_URL` / `DATABASE_URL` | Fallbacks (order: `POSTGRES_URL` → `POSTGRES_URL_NON_POOLING` → `DATABASE_URL` → `NEON_DATABASE_URL`). Managed by the Neon integration, so they can be stale. Preview keeps using these (hostHash `884539a08487`). Required by login lockout (fail closed without a database URL) |
| `STRIPE_SECRET_KEY` | `sk_live_...`. `lib/stripe-mode.ts` refuses to mix modes |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | `pk_live_...` (**observed live** in saferu.com public JS on 2026-11-29; no `pk_test_`, `sk_` or `whsec_` in the 30 chunks scanned) |
| `STRIPE_WEBHOOK_SECRET` | Signing secret of the **active** Production live webhook: `https://saferu-backend.vercel.app/api/webhooks/stripe` (not the disabled saferu.com endpoint) |
| `OPENAI_API_KEY` | Present; project budget alert set |
| `RESEND_API_KEY`, `RESEND_FROM` | `RESEND_FROM` is **required in production** (e.g. `SaferU <support@saferu.com>`); sending from `onboarding@resend.dev` is refused. Email verification and password reset depend on it |
| `NEXT_PUBLIC_APP_URL` / `APP_URL` | `https://saferu.com` (used for Stripe return URLs and verification links) |
| `ADMIN_PASSWORD_HASH`, `ADMIN_LOGIN_EMAIL` | Present (bootstrap admin) |
| `BLOB_READ_WRITE_TOKEN` | Present (Graphic Studio and logos) |
| `SAFERU_COMMERCIAL_VALIDATION` | **Must NOT be set** in Production |
| `SAFERU_CONTENT_CUTOVER_SECRET` | Remove after cutover (P-10) |

**No new environment variable** is introduced by login lockout (it only needs the existing database URL). Verify rather than assume (P-4).

### 2B. Stripe live (P-5) — owner-verified 2026-11-29

Source of truth: `SAFERU_LIVE_WEBHOOK_CORRECTION.md` + owner Live Dashboard review (no settings changed).

| Item | Owner-verified result |
|---|---|
| Active webhook | `https://saferu-backend.vercel.app/api/webhooks/stripe` — **Active**, 8 events, **0%** error rate |
| Obsolete webhook | `https://saferu.com/api/webhooks/stripe` — **Disabled** |
| Event deliveries shown | None listed on the active endpoint (no blind replay; nothing to reconcile from the quota window UI) |
| Payment Links | **None** |
| Pricing Tables | **None** |
| Legacy catalog product | SaferU Press Center **$30/month** (`prod_UaIbLJsiTTisj9` / `price_1Tb7zuBvNcRnk7zLkjWl6vI0`) — **Active product, zero active subscriptions** |
| Intended $99 / $999 / packs in Dashboard Products | **Not listed** — expected: RC Checkout uses inline `price_data` from `lib/products.ts`, not catalog Price IDs (see pricing architecture note below) |
| Customer portal (default) | **Saved and usable:** payment method updates on; invoice history on; cancel at **period end** on; **upgrades/downgrades off** (matches `price_data` architecture — no catalog plans to switch between) |

**Pricing architecture (do not change without approval):** Checkout creates amounts via `price_data` ($99 month / $999 year / $10–$50 packs). App Checkout cannot charge the legacy $30 Price ID. Catalog products are optional for reporting/tax later; absence is **not** a deploy blocker if app Checkout is the only sales path.

**$30 residual risk:** App + Stripe Payment Links / Pricing Tables are clear. Owner confirmed SaferU never sold via Squarespace (no legacy Squarespace sales path). Legacy $30 catalog product remains in Stripe with zero active subscriptions; app entitlement no longer accepts it.

**Entitlement security (getIsPaidByEmail) — fixed before deploy:** Press Center "paid" requires a **qualifying** SaferU subscription (lib/press-center-entitlement.ts): metadata.productId ∈ {pio-tool-monthly, pio-tool-annual} **or** recurring line amount/interval matching $99/month / $999/year. Legacy $30/month and unrelated Stripe subscriptions do **not** unlock access. Duplicate-sub checkout guard uses the same qualifier. Unit tests: lib/press-center-entitlement.test.ts.

**Preview pack purchase conflict — resolved:** A prior “unpaid only” note came from the **wrong Stripe sandbox** (MCP `acct_1UfQvUJ8tbI1erre`). Preview keys use **`acct_1UfQv6R5oqndPapk`**. Re-verified 2026-11-29 via Stripe CLI: session `cs_test_a0Z7HiGO1foqcxEFUwDiu4tsLxIQLtFnlqwmTY9jyKM66D294AaDU9Sa4o` is `payment_status=paid`, `amount_total=2000`, `productId=generations-12`, PI `pi_3UhIBxR5oqndPapk0QkbVffO` **succeeded**, event `evt_1UhIBzR5oqndPapkoR4uHp61`. Artifact `tmp-iso/press-audit/qa-pack-purchase.json` summary **PASS** (webhook credit, ledger, confirmation UI, translate −3k from packs). **Actual paid test Checkout — not ledger-only.**

**Test-mode empty-metadata $99 (not Production):** `cs_test_a08Rxcr2…` / `sub_1Ug4FP…` (2026-11-26, older MCP sandbox) — pre-`917e849` empty metadata; leave untouched.

### 2A. Neon Production backup (P-1, P-2): exact procedure

Do this inside the release window, after the last customer-impacting change and **before** the Vercel deploy. Nothing below prints or stores a connection string in this repo.

**Step 1. Identify the Production Neon project and endpoint by hostHash `d9e5e04eb3dd`.**
The app's fingerprint is `sha256(<database hostname>)` truncated to 12 hex characters (see `dbHostFingerprint` in `app/api/admin/preview-token-exhaust/route.ts`). In the Neon console, open each project, then *Connect* and copy only the **hostname** (the `ep-...neon.tech` part, **not** the password). Hash it locally:

```powershell
node -e "console.log(require('crypto').createHash('sha256').update(process.argv[1]).digest('hex').slice(0,12))" ep-xxxx-xxxx-pooler.us-east-2.aws.neon.tech
```

Check both the `-pooler` and the direct hostname; whichever env var the app reads (`POSTGRES_URL` first, see `getConfiguredDatabaseEnvVar` in `lib/db.ts`) is the one that must print `d9e5e04eb3dd`. The project and branch whose endpoint prints that value is **Production**. Write down the Neon project id and the parent branch name (usually `main`/`production`). If nothing matches, stop: you are looking at the wrong project (Preview/commercial validation is `884539a08487`).

**Step 2. Record the point-in-time-restore anchor.**

```powershell
$anchor = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ"); $anchor
```

Confirm in the console (*Project settings > Storage / Restore window*) that the project's history retention window covers at least the deploy time plus 24 hours. If it does not (free tier retention is short), the named branch in step 3 is the only safe copy, so do step 3 and keep it for at least 7 days.

**Step 3. Create a named backup branch (copy-on-write snapshot).**

```powershell
npx neonctl@latest auth
npx neonctl@latest projects list
npx neonctl@latest branches list --project-id <PROJECT_ID>
npx neonctl@latest branches create --project-id <PROJECT_ID> --name pre-release-login-lockout-<YYYYMMDD-HHMM> --parent <PRODUCTION_BRANCH_NAME>
```

Console alternative: *Branches > Create branch*, parent = the Production branch, **Data = Current data** (or *Past data* with the step 2 timestamp), name as above. Do **not** attach the Production app or any env var to this branch. It holds real member emails and password hashes: restrict access, delete it after the release has been stable for 7-14 days.

**Step 4. Optional named snapshot.** If the project has Neon *Backup & Restore > Snapshots*, create one named `pre-release-login-lockout-<date>` as a second copy.

**Step 5. Verify the backup (checklist below).**

**Step 6. Dry-run the migration on the backup branch** (not on Production). Create a **temporary child branch of the backup**, connect with the app role, and execute the DDL in section 3 (`CREATE TABLE IF NOT EXISTS login_attempt_state ...` etc.). It must succeed with no error. Delete the temporary child branch afterwards. This closes P-12 without touching Production.

**Step 7. Table exports** (P-2). Use the **direct (non-pooled)** connection string from the console, in a shell variable, never in a file in the repo:

```powershell
$env:PGURL = "<paste from Neon console>"
foreach ($t in "pio_token_balances","pio_token_reservations","free_members","member_sessions","stripe_processed_events","graphic_studio_records") {
  pg_dump --data-only --no-owner --table=$t $env:PGURL | Set-Content -Encoding utf8 "D:\saferu-backup\$t.sql"
}
Remove-Item Env:PGURL
```

**Backup verification checklist (all must be ticked, record results in section 9):**

- [ ] The branch `pre-release-login-lockout-<date>` shows state **ready**, parent = the Production branch, created within the last 15 minutes
- [ ] Its creation timestamp and the step 2 anchor are written in section 9
- [ ] Read-only connect to the backup branch works (use a temporary compute or a child branch; never reuse the Production connection string)
- [ ] Row counts on the backup equal Production for `free_members`, `pio_token_balances`, `pio_token_ledger` (may be absent on old Production), `stripe_processed_events` (counts may differ by a few rows if customers are active; they must be within the traffic you saw in the interval)
- [ ] `SELECT max(updated_at) / max(created_at)` style spot-check on `pio_token_balances` and `free_members` is within minutes of the anchor
- [ ] Two members' balances recorded from the backup (`remaining` = quota minus `monthly_used` plus `packs`) match what `GET /api/pio/generations` returned for the same members before deploy (this is also the "before" evidence for check 5.1.3)
- [ ] `pg_dump` files exist, are non-empty, and `free_members.sql` contains the expected row count (`grep -c "^COPY\|^INSERT"` or open and eyeball)
- [ ] Section 3 DDL ran cleanly on a child of the backup (P-12)
- [ ] The restore command for the **rollback section** (section 7.1) was read once and the person who would run it is named

## 3. Database migrations

The app creates and alters tables at runtime in `lib/db.ts` (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`). They run on the first request after deploy that calls `ensureSchema()`. For this RC the changes are:

| Change | Type | Risk |
|---|---|---|
| **`login_attempt_state`** (`email_key TEXT PRIMARY KEY`, `failed_count INT`, `locked_until_ms BIGINT`, `updated_at_ms BIGINT`) + `blocked_count INT NOT NULL DEFAULT 0` + index `idx_login_attempt_state_updated` | new table, additive, `IF NOT EXISTS` | Starts empty. Keys are `member:<sha256>` / `admin:<sha256>` of the normalized login identifier (no raw emails, no passwords). Rows older than 30 days with no active lock are purged opportunistically |
| **`login_security_events`** (`id`, `created_at_ms`, `email_key`, `event_type`, `ip_key`, `detail`) + index `idx_login_security_events_key (email_key, created_at_ms)` | new table, additive, `IF NOT EXISTS` | Append-only audit trail: `login_failed`, `lockout_started`, `login_success_reset`. `ip_key` is a 16-char SHA-256 prefix, never a raw IP. Best-effort writes: an event insert failure never blocks login |
| `free_members.email_verified_at BIGINT` | add column if missing | Additive. The read-only Production assessment saw email verification already in the deployed source, so this column most likely exists. If it does not, existing members have NULL. Email verification is enforced for Press Center routes (`requireEmailVerified`), so check Production for `email_verified_at IS NULL` among paying members first and backfill (owner-approved) or rely on the in-app resend flow |
| `pio_token_ledger` + index | new table | Additive; starts empty. Old reservations have no ledger rows (history begins at deploy) |
| `pio_token_reservations`: `feature, action, description, member_id, project_title, monthly_consumed, packs_consumed, balance_before, balance_after, finalized_at` | add columns | Additive, nullable. Reservations held across the deploy settle using the recorded split or fall back safely |
| `stripe_processed_events`, `rate_limit_buckets`, `email_verification_tokens`, `password_reset_tokens` | create if missing | Additive |
| `graphic_studio_records`, `agency_voice_memory`, `agency_settings_profiles`, `member_last_logins` | create if missing | Additive |

Nothing is dropped, renamed or retyped, so the previous deployment keeps working against the migrated database (rollback-safe). The two login tables are simply ignored by the old code.

DDL actually executed (for the section 2A step 6 dry run; copied from `lib/db.ts`):

```sql
CREATE TABLE IF NOT EXISTS login_attempt_state (
  email_key TEXT PRIMARY KEY,
  failed_count INT NOT NULL DEFAULT 0,
  locked_until_ms BIGINT,
  updated_at_ms BIGINT NOT NULL
);
ALTER TABLE login_attempt_state ADD COLUMN IF NOT EXISTS blocked_count INT NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_login_attempt_state_updated ON login_attempt_state (updated_at_ms);
CREATE TABLE IF NOT EXISTS login_security_events (
  id TEXT PRIMARY KEY,
  created_at_ms BIGINT NOT NULL,
  email_key TEXT NOT NULL,
  event_type TEXT NOT NULL,
  ip_key TEXT,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS idx_login_security_events_key ON login_security_events (email_key, created_at_ms);
```

### 3A. Pre-deploy SQL checks (read-only, owner runs on Production Neon; no writes)

```sql
-- members who would be blocked by email verification
SELECT count(*) FROM free_members WHERE email_verified_at IS NULL;
-- held reservations that would straddle the deploy
SELECT count(*) FROM pio_token_reservations WHERE status = 'held';
```

**B-1 investigation (P-3). Read-only. Do not modify balances.**

```sql
-- Size pack balances vs expected purchases (owner runs on Production Neon)
SELECT count(*) AS members_with_packs,
       sum(packs) AS total_packs,
       avg(packs)::bigint AS avg_packs,
       max(packs) AS max_packs
FROM pio_token_balances WHERE packs > 0;
-- Compare to Stripe one-time pack Checkout sessions / payment intents for generations-* products (Dashboard).
```

How to compare (Dashboard, live mode): *Payments* filtered to one-time payments of **$10 / $20 / $50** (names "25,000 AI Tokens", "50,000 AI Tokens", "125,000 AI Tokens"; Checkout metadata `productId` = `generations-5` / `generations-12` / `generations-35`). Expected purchased tokens = 25,000 x n10 + 50,000 x n20 + 125,000 x n50 (net of refunds). Compare with `total_packs`. A `total_packs` much greater than expected purchases, spread across many members, is the B-1 refund-to-packs inflation (not fraud). A few members with very large `max_packs` and a Stripe purchase history that does not explain them deserve a closer look in the ledger after the deploy (the ledger starts empty at deploy, so pre-deploy history is only in Stripe plus these totals).

## 4. Release sequence

| Step | Action | Who |
|---|---|---|
| 1 | Pick a low-traffic window. Announce nothing to customers (no downtime expected) | owner |
| 2 | P-1 and P-2 done (section 2A); record Neon branch name and time | owner |
| 3 | Push the RC commit + any docs commit to GitHub. Do **not** merge the unstaged site work | owner |
| 4 | Clone clean at the commit; confirm `git log -1` is the intended SHA and `git status` is clean | agent/owner |
| 5 | `npm ci && npm run test:login-security && npm run test:commercial && npm run test:press-center && npx next build` | agent |
| 5b | Preview only: after any Preview deploy, `GET /api/admin/preview-token-exhaust?email=press-qa@saferu.com` (header `x-saferu-preview-migrate` = deployed full SHA) must report `hostHash 884539a08487`. If it reports anything else, stop and redeploy from the named branch | agent |
| 6 | **Preview rehearsal on the Production-shaped config is not possible** (Preview is isolated by design). Instead: deploy to Production with `vercel --prod` from the clean clone **only after** P-1 to P-6 and P-12 to P-16 are ticked | owner |
| 7 | Watch the build, then the first 10 minutes of runtime logs (section 6) | owner |
| 8 | Run post-deploy checks (section 5) with a **real test account and a throwaway member**, not a customer | owner |
| 9 | If any check in 5.1 fails: rollback (section 7). If only 5.2 items fail: file and continue | owner |

## 5. Post-deploy checks

### 5.1 Must pass (rollback triggers)

1. `https://saferu.com`, `/pricing`, `/sign-in`, `/sign-up`, `/robots.txt`, `/sitemap.xml` return 200.
2. Sign up a brand-new throwaway member: verification email arrives from `RESEND_FROM`, the link verifies, sign-in works.
3. Existing paid member signs in (correct password); `/pio-tool` loads; `GET /api/pio/generations` returns the **same remaining balance as before the deploy** (record before and after for two members).
   - **3b. Login lockout on the throwaway member only:** (a) one wrong password returns **401** with "2 attempts remaining" (a **500** here means the login tables cannot be written: roll back, see P-12); (b) a second wrong password returns "1 attempt remaining"; (c) the third wrong password returns **429** with exactly: "For your security, sign-in is temporarily unavailable after multiple unsuccessful attempts. Please try again in 15 minutes."; (d) the **correct** password is also refused with 429 while locked; (e) clear the lock with the section 7.2 SQL, then the correct password signs in (200) and the next wrong password shows "2 attempts remaining" again (counter reset). Never run this against a real customer, `a@saferu.com` or the admin.
   - 3c. Forgot-password for the throwaway email still sends while it is locked (reset is deliberately not locked).
4. One press-release generation by a staff account: non-empty, tokens decrease by the amount shown, a ledger row appears in the admin Members token usage panel.
5. Insufficient-token path on a staff account with a small balance: 403 `OUT_OF_TOKENS`, modal shows three packs, nothing charged.
6. Stripe: Dashboard (live) shows the webhook endpoint **healthy**; no 4xx/5xx on deliveries in the first 30 minutes.
7. `/api/admin/preview-token-exhaust` and `/api/admin/preview-qa-member` return **404 or 403** in Production (they must never operate there).
8. `GET https://saferu.com/data/admin-users.json` and `/.env` return 404 (probe once, as the owner).
9. Admin sign-in with the correct password works once (200). Do **not** probe admin with wrong passwords in Production.

### 5.2 Should pass

10. First real token-pack purchase (own card, smallest pack, refund after): the success page shows "N AI tokens added", balance rises by N, the ledger shows `pack_purchase`, a second webhook delivery is ignored (idempotent). *Preview rehearsal on 2026-11-29 (Stripe test mode, `$20` / 50,000-token pack, test card 4242, press-qa, hostHash `884539a08487`): checkout completed in the sandbox account `acct_1UfQv6R5oqndPapk`, "50,000 AI tokens added" shown, balance +50,000 exactly once, ledger `pack_purchase`, a replayed webhook was ignored, and a translate call settled 3,000 tokens from the purchased pack. Details in `PRESS_CENTER_AUDIT_REPORT.md` section 18.5. The Production run is the live-mode equivalent and is the only remaining unproven step.*
11. Graphic Studio: one graphic settles at 10,000 tokens and one revise at 8,000.
12. PDF export prints without placeholder text.
13. History: sign in as two staff accounts in one browser; the second sees none of the first's drafts.
14. X posts: 280 characters or fewer on X; Facebook not clipped.

### 5.3 Watch for 24 hours

Vercel runtime errors on `/api/pio/*`, `/api/members/login`, `/api/admin/login` and `/api/webhooks/stripe`; OpenAI spend per hour versus baseline; count of `ai_refund` rows (should be rare); support inbox for "charged but blank", "can't sign in", "locked out", "email not received"; login security events (section 6.1).

## 6. Metrics and alerts to look at

- 5xx rate on `/api/pio/*`, `/api/members/*`, `/api/admin/login`, `/api/webhooks/stripe`
- **429 rate on `/api/members/login` and `/api/admin/login`** (lockout responses; a handful per day is normal, a sudden spike means credential stuffing or a lockout-DoS)
- Stripe webhook failures and retries
- `pio_token_ledger` rows by `kind` per hour (`ai_settle`, `ai_refund`, `pack_purchase`, `admin_*`)
- Members hitting `OUT_OF_TOKENS` and the pack conversion rate
- Resend delivery and bounce rate for verification emails

### 6.1 Login lockout monitoring (read-only SQL, owner)

Event types: `login_failed`, `lockout_started`, `login_success_reset`. Keys are hashes: to look up a known account, compute `'member:' || encode(sha256(convert_to(lower(trim('<email>')),'UTF8')),'hex')` (ASCII emails; admin keys are `admin:` + hash of `id:<adminId>`, so use the aggregate queries for admin).

```sql
-- last hour by event type
SELECT event_type, count(*) AS n
FROM login_security_events
WHERE created_at_ms > (extract(epoch FROM now()) * 1000 - 3600000)::bigint
GROUP BY 1 ORDER BY 2 DESC;

-- accounts currently locked
SELECT count(*) AS locked_now
FROM login_attempt_state
WHERE locked_until_ms > (extract(epoch FROM now()) * 1000)::bigint;

-- lockouts started per hour, last 24h (alert if >10/h or a single account repeats)
SELECT date_trunc('hour', to_timestamp(created_at_ms / 1000.0)) AS hr, count(*) AS lockouts, count(DISTINCT email_key) AS distinct_accounts
FROM login_security_events
WHERE event_type = 'lockout_started'
  AND created_at_ms > (extract(epoch FROM now()) * 1000 - 86400000)::bigint
GROUP BY 1 ORDER BY 1 DESC;

-- one source locking many accounts (credential stuffing signature)
SELECT ip_key, count(DISTINCT email_key) AS accounts_locked
FROM login_security_events
WHERE event_type = 'lockout_started'
  AND created_at_ms > (extract(epoch FROM now()) * 1000 - 86400000)::bigint
GROUP BY 1 HAVING count(DISTINCT email_key) >= 3 ORDER BY 2 DESC;

-- admin lockouts (should be zero; any hit is worth a look)
SELECT to_timestamp(created_at_ms / 1000.0) AS at, ip_key, detail
FROM login_security_events
WHERE event_type = 'lockout_started' AND email_key LIKE 'admin:%'
ORDER BY created_at_ms DESC LIMIT 20;
```

Alert thresholds: any admin `lockout_started`; more than 10 `lockout_started` in an hour; one `ip_key` tripping 3 or more accounts; `lockout_started` for a paying member who then emails support (check with the throwaway-style key lookup, section 7.2).

## 7. Rollback

### 7.1 Application and data

| Situation | Action |
|---|---|
| Bad build or runtime errors, no data harm | `vercel rollback` to `dpl_5iEpoVmnKBQyX4JZRx32dFN3XtWq` (or Vercel dashboard: Promote the previous deployment). The schema stays migrated; the old code ignores the new columns and tables, **including the login tables** |
| Sign-in broken (500 on wrong password or on good login) | Roll back the app immediately (previous deployment has no lockout). The login tables can stay; they are inert. Then diagnose DB permissions (P-12) before re-deploying |
| Lockout misfires (legitimate members locked repeatedly, admin locked) | First clear the specific lock (7.2). If widespread, roll back the app; no data repair is needed. Do **not** drop the tables during an incident |
| Wrong token balances or double credits | Pause: put the app in maintenance (promote the previous deployment), then restore the affected rows from P-1/P-2 using the Neon branch. Reconcile `pio_token_balances` against the ledger and Stripe before reopening |
| Stripe webhook failing | Roll back the app; Stripe retries failed events for up to 3 days, and `stripe_processed_events` keeps replays idempotent. Do not edit the webhook secret during an incident unless it is the proven cause |
| Email verification locks out existing paying members | Backfill `email_verified_at` for members with an active subscription (labeled, owner-approved SQL), or roll back |
| Suspected data corruption | Restore from the P-1 branch into a **new** branch (`neonctl branches create --parent <backup-branch>`, or Console *Restore* with **Preserve under name**), compare, then repoint only with owner approval. If restoring in place with `neonctl branches restore`, run `neonctl branches restore --help` first and always pass a `--preserve-under-name` so the current state is kept. Never restore over Production blindly |

**Subscription and token preservation.** Rollback and the migration never touch `pio_token_balances`, Stripe subscriptions or customers. Entitlement is read live from Stripe (`getIsPaidByEmail`: qualifying Press Center active/trialing subscription), so a code rollback cannot remove paid access. Monthly allowance and purchased packs live in `pio_token_balances` and survive both a code rollback and the additive DDL. A Neon **restore** is the only operation that can lose data: it discards every balance change, member signup and password change made after the restore point, so use it only as a last resort and reconcile against Stripe and the ledger first. Rollback is **not** a way to undo token credits that already happened; those need the ledger.

### 7.2 Clearing one member's lock (owner-approved write, support only)

```sql
-- inspect first
SELECT failed_count, to_timestamp(locked_until_ms / 1000.0) AS locked_until
FROM login_attempt_state
WHERE email_key = 'member:' || encode(sha256(convert_to(lower(trim('person@example.gov')),'UTF8')),'hex');

-- clear (writes one row; record who/why in the support ticket)
DELETE FROM login_attempt_state
WHERE email_key = 'member:' || encode(sha256(convert_to(lower(trim('person@example.gov')),'UTF8')),'hex');
```

## 8. Known risks accepted at release

- Existing inflated `packs` in Production from B-1 are not repaired by the deploy (P-3 decides).
- P-5 Stripe live webhook + portal + no Payment Links/Pricing Tables: **owner-verified 2026-11-29** (section 2B). Legacy $30 catalog product remains but has zero active subscriptions; confirm Squarespace is not still selling it.
- Entitlement now requires a qualifying Press Center subscription (P-17 / section 2B); legacy $30 no longer unlocks access.
- Neon project `flat-moon-28798815` / `neon-red-flame` is on **Launch** (upgraded 2026-11-29). Keep spending notifications on; monitor Overview transfer/compute/storage. Do not run bulk QA dumps against Production.
- Live Dashboard Products list does not show $99/$999/packs because Checkout uses `price_data` — not a customer overcharge defect.
- Login lockout is a lockout-DoS lever for anyone who knows an email (P-15). Reset-by-email still works.
- Graphic logo placement and the graphic review-warning no-charge branch were not exercised live.
- Contradictory-fact review notes (B-2) remain a Medium open item.
- `data/admin-users.json` and friends are still tracked in git (P-9).

## 9. Contacts and records to fill in at release time

| Field | Value |
|---|---|
| Neon project id / Production branch / hostHash check (`d9e5e04eb3dd`) | |
| Neon backup branch / timestamp / PITR anchor | |
| Backup verification checklist result | |
| Deployed SHA | |
| Production deployId | |
| Window start / end | |
| Balances before/after (two members) | |
| Result of checks 5.1 (incl. 3b lockout) / 5.2 | |
| Decision on B-1 inflated packs | |
| Decision on goodwill credits | |
