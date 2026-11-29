# SaferU Production Release Plan: Press Center RC `917e849`

Status: **PLAN ONLY. Nothing here has been run against Production.** Commercial testing is paused. Written 2026-11-29 after the Press Center audit (`PRESS_CENTER_AUDIT_REPORT.md`, sections 14-17).

| | |
|---|---|
| Release candidate | commit `917e849` on `staging/ai-lean-v2` (parent `c7fa0b6`) |
| Verified on Preview | `dpl_5tLTiYtcGD2R1Bnw8oEWNo8pEMWL`, alias `saferu-commercial-validation.vercel.app`, Neon hostHash `884539a08487` |
| Currently in Production | `dpl_5iEpoVmnKBQyX4JZRx32dFN3XtWq` (saferu.com, www, saferu-backend.vercel.app), built by CLI from `c7fa0b6` + a dirty tree at 14:09 ET 2026-11-28. Not reproducible from git |
| Production Neon hostHash | `d9e5e04eb3dd` (never use this value in a Preview deploy; the QA routes refuse it) |
| Production DB changes | **Additive and idempotent** (see section 3). No column or table is dropped or retyped |

## 0. Rules for the release

1. Deploy **a commit**, never a working tree. Push `917e849` (and the docs commit) to GitHub first so the deployment carries real git metadata.
2. Deploy from a clean clone whose `origin` is the real GitHub URL (a git worktree or a local-path clone gets no git metadata from the Vercel CLI; this cost three extra Preview deploys during the audit).
3. Low-traffic window, one person watching logs, rollback decision made in advance (section 7).
4. No pricing, plan or Stripe catalog change in this release.
5. The unstaged site/SEO/content-migration work is **not** part of this release. It needs its own plan; do not bundle it.

## 1. Pre-release checklist (all must be "done" before the window)

| ID | Item | Owner | Done |
|---|---|---|---|
| P-1 | **Neon backup**: create a named branch or snapshot of the Production database (and note the point-in-time-restore timestamp) immediately before deploy. Record branch name and time here | owner | [ ] |
| P-2 | **Export tables** (belt and braces, CSV or `pg_dump`) for `pio_token_balances`, `pio_token_reservations`, `free_members`, `member_sessions`, `stripe_processed_events`, `graphic_studio_records`. Store outside the repo | owner | [ ] |
| P-3 | **Read-only B-1 sizing query** on Production Neon (no writes): `SELECT count(*) FILTER (WHERE packs > 0), sum(packs) FROM pio_token_balances;` and compare with Stripe token-pack purchases (`saferu_tokens_25k/50k/125k`). Decide: leave inflated packs as goodwill, or apply labeled admin adjustments. **The deploy does not repair existing inflation** | owner | [ ] |
| P-4 | **Production env verification** in the Vercel dashboard (names and modes only, do not paste values): see section 2 | owner | [ ] |
| P-5 | **Stripe live**: the webhook endpoint for `https://saferu.com/api/webhooks/stripe` is enabled, its signing secret equals Production `STRIPE_WEBHOOK_SECRET`, and `STRIPE_SECRET_KEY` is `sk_live_`. Events delivered: `checkout.session.completed`, `invoice.paid`, `customer.subscription.*`. Production price ids still match `saferu_press_center_monthly/annual` and the three token packs | owner | [ ] |
| P-6 | Confirm **Preview env vars are not reused**: Preview uses the isolated Neon (`884539a08487`), Stripe test mode, and `SAFERU_COMMERCIAL_VALIDATION`. Production must not have `SAFERU_COMMERCIAL_VALIDATION` set | owner | [ ] |
| P-7 | Run once more on the exact commit: `npm run test:commercial`, `test:press-center`, `test:press-dates`, `test:graphic-studio`, and `next build` (all green on 2026-11-29) | agent/owner | [ ] |
| P-8 | Decide support stance for members affected by Production defects #1, #2, #5 (blank or useless charged output). Goodwill refunds are an **owner decision**; none were made | owner | [ ] |
| P-9 | **Repo hygiene:** `data/admin-users.json`, `free-members.json`, `member-sessions.json` are tracked in git (admin password hashes, member data). Move admins to `ADMIN_PASSWORD_HASH` + DB or env, rotate the admin password, `git rm --cached` the files, add `data/admin-users.json` to `.vercelignore`. Not blocking the RC, but do it before the repo is shared more widely | owner | [ ] |
| P-10 | Remove `SAFERU_CONTENT_CUTOVER_SECRET` from Production once cutover work is complete | owner | [ ] |
| P-11 | Tell shared-computer agencies (optional) that history now lives per member in the browser: **old, pre-release history stored under the unscoped key is no longer shown automatically**; the member sees an import or discard prompt (`legacy-local-data-notice`) | owner | [ ] |

## 2. Environment (Production), names only

Must exist and be correct (Production scope, not Preview):

| Variable | Requirement |
|---|---|
| `POSTGRES_URL` / `DATABASE_URL` | Production Neon only (hostHash `d9e5e04eb3dd`) |
| `STRIPE_SECRET_KEY` | `sk_live_...`. `lib/stripe-mode.ts` refuses to mix modes |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | `pk_live_...` (already observed live) |
| `STRIPE_WEBHOOK_SECRET` | Signing secret of the **Production** webhook endpoint |
| `OPENAI_API_KEY` | Present; project budget alert set |
| `RESEND_API_KEY`, `RESEND_FROM` | `RESEND_FROM` is **required in production** (e.g. `SaferU <support@saferu.com>`); sending from `onboarding@resend.dev` is refused. Email verification and password reset depend on it |
| `NEXT_PUBLIC_APP_URL` / `APP_URL` | `https://saferu.com` (used for Stripe return URLs and verification links) |
| `ADMIN_PASSWORD_HASH`, `ADMIN_LOGIN_EMAIL` | Present (bootstrap admin) |
| `BLOB_READ_WRITE_TOKEN` | Present (Graphic Studio and logos) |
| `SAFERU_COMMERCIAL_VALIDATION` | **Must NOT be set** in Production |
| `SAFERU_CONTENT_CUTOVER_SECRET` | Remove after cutover (P-10) |

No new environment variable is introduced by `917e849` beyond what Preview already uses. Verify rather than assume (P-4).

## 3. Database migrations

The app creates and alters tables at runtime in `lib/db.ts` (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`). They run on first request after deploy. For `917e849` the changes are:

| Change | Type | Risk |
|---|---|---|
| `free_members.email_verified_at BIGINT` | add column if missing | Additive. The read-only Production assessment saw email verification already in the deployed source, so this column most likely exists. If it does not, existing members have NULL. Email verification is enforced for Press Center routes (`requireEmailVerified`), so check Production for `email_verified_at IS NULL` among paying members first and backfill (owner-approved) or rely on the in-app resend flow |
| `pio_token_ledger` + index | new table | Additive; starts empty. Old reservations have no ledger rows (history begins at deploy) |
| `pio_token_reservations`: `feature, action, description, member_id, project_title, monthly_consumed, packs_consumed, balance_before, balance_after, finalized_at` | add columns | Additive, nullable. Reservations held across the deploy settle using the recorded split or fall back safely |
| `stripe_processed_events`, `rate_limit_buckets`, `email_verification_tokens`, `password_reset_tokens` | create if missing | Additive |
| `graphic_studio_records`, `agency_voice_memory`, `agency_settings_profiles`, `member_last_logins` | create if missing | Additive |

Nothing is dropped, renamed or retyped, so the previous deployment keeps working against the migrated database (rollback-safe).

**Pre-deploy SQL checks (read-only):**

```sql
-- members who would be blocked by email verification
SELECT count(*) FROM free_members WHERE email_verified_at IS NULL;
-- held reservations that would straddle the deploy
SELECT count(*) FROM pio_token_reservations WHERE status = 'held';
-- B-1 sizing (P-3)
SELECT count(*) FILTER (WHERE packs > 0) AS members_with_packs, coalesce(sum(packs),0) AS total_packs FROM pio_token_balances;
```

## 4. Release sequence

| Step | Action | Who |
|---|---|---|
| 1 | Pick a low-traffic window. Announce nothing to customers (no downtime expected) | owner |
| 2 | P-1 and P-2 done; record Neon branch name and time | owner |
| 3 | Push `917e849` + docs commit to GitHub. Do **not** merge the unstaged site work | owner |
| 4 | Clone clean at the commit; confirm `git log -1` is the intended SHA and `git status` is clean | agent/owner |
| 5 | `npm ci && npm run test:commercial && npm run test:press-center && npx next build` | agent |
| 6 | **Preview rehearsal on the Production-shaped config is not possible** (Preview is isolated by design). Instead: deploy to Production with `vercel --prod` from the clean clone **only after** P-1 to P-6 are ticked | owner |
| 7 | Watch the build, then the first 10 minutes of runtime logs (section 6) | owner |
| 8 | Run post-deploy checks (section 5) with a **real test account**, not a customer | owner |
| 9 | If any check in 5.1 fails: rollback (section 7). If only 5.2 items fail: file and continue | owner |

## 5. Post-deploy checks

### 5.1 Must pass (rollback triggers)

1. `https://saferu.com`, `/pricing`, `/sign-in`, `/sign-up`, `/robots.txt`, `/sitemap.xml` return 200.
2. Sign up a brand-new throwaway member: verification email arrives from `RESEND_FROM`, the link verifies, sign-in works.
3. Existing paid member signs in; `/pio-tool` loads; `GET /api/pio/generations` returns the **same remaining balance as before the deploy** (record before and after for two members).
4. One press-release generation by a staff account: non-empty, tokens decrease by the amount shown, a ledger row appears in the admin Members token usage panel.
5. Insufficient-token path on a staff account with a small balance: 403 `OUT_OF_TOKENS`, modal shows three packs, nothing charged.
6. Stripe: Dashboard shows the webhook endpoint **healthy**; no 4xx/5xx on deliveries in the first 30 minutes.
7. `/api/admin/preview-token-exhaust` and `/api/admin/preview-qa-member` return **404 or 403** in Production (they must never operate there).
8. `GET https://saferu.com/data/admin-users.json` and `/.env` return 404 (probe once, as the owner).

### 5.2 Should pass

9. First real token-pack purchase (own card, smallest pack, refund after): the success page shows "N AI tokens added", balance rises by N, the ledger shows `pack_purchase`, a second webhook delivery is ignored (idempotent).
10. Graphic Studio: one graphic settles at 10,000 tokens and one revise at 8,000.
11. PDF export prints without placeholder text.
12. History: sign in as two staff accounts in one browser; the second sees none of the first's drafts.
13. X posts: 280 characters or fewer on X; Facebook not clipped.

### 5.3 Watch for 24 hours

Vercel runtime errors on `/api/pio/*` and `/api/webhooks/stripe`; OpenAI spend per hour versus baseline; count of `ai_refund` rows (should be rare); support inbox for "charged but blank", "can't sign in", "email not received".

## 6. Metrics and alerts to look at

- 5xx rate on `/api/pio/*`, `/api/members/*`, `/api/webhooks/stripe`
- Stripe webhook failures and retries
- `pio_token_ledger` rows by `kind` per hour (`ai_settle`, `ai_refund`, `pack_purchase`, `admin_*`)
- Members hitting `OUT_OF_TOKENS` and the pack conversion rate
- Resend delivery and bounce rate for verification emails

## 7. Rollback

| Situation | Action |
|---|---|
| Bad build or runtime errors, no data harm | `vercel rollback` to `dpl_5iEpoVmnKBQyX4JZRx32dFN3XtWq` (or Vercel dashboard: Promote the previous deployment). The schema stays migrated; the old code ignores the new columns and tables |
| Wrong token balances or double credits | Pause: put the app in maintenance (promote the previous deployment), then restore the affected rows from P-1/P-2 using the Neon branch. Reconcile `pio_token_balances` against the ledger and Stripe before reopening |
| Stripe webhook failing | Roll back the app; Stripe retries failed events for up to 3 days, and `stripe_processed_events` keeps replays idempotent. Do not edit the webhook secret during an incident unless it is the proven cause |
| Email verification locks out existing paying members | Backfill `email_verified_at` for members with an active subscription (labeled, owner-approved SQL), or roll back |
| Suspected data corruption | Restore the Neon branch from P-1 to a **new** branch, compare, then repoint only with owner approval. Never restore over Production blindly |

Rollback is safe at the schema level because all migrations are additive. It is **not** a way to undo token credits that already happened; those need the ledger.

## 8. Known risks accepted at release

- Existing inflated `packs` in Production from B-1 are not repaired by the deploy (P-3 decides).
- No real Stripe-paid pack purchase was exercised on `917e849` (check 9 covers it in the first hour).
- Graphic logo placement and the graphic review-warning no-charge branch were not exercised live.
- Contradictory-fact review notes (B-2) remain a Medium open item.
- `data/admin-users.json` and friends are still tracked in git (P-9).

## 9. Contacts and records to fill in at release time

| Field | Value |
|---|---|
| Neon backup branch / timestamp | |
| Deployed SHA | |
| Production deployId | |
| Window start / end | |
| Balances before/after (two members) | |
| Result of checks 5.1 / 5.2 | |
| Decision on B-1 inflated packs | |
| Decision on goodwill credits | |
