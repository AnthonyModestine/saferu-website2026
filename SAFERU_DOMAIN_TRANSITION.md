# SaferU Domain Transition Plan (Squarespace → Vercel)

**Status:** Planning only — **do not execute** until explicitly authorized.  
**Current public site:** https://saferu.com / https://www.saferu.com → **Squarespace** (verified 2026-11-24).  
**Intended app host (today):** https://saferu-backend.vercel.app/  
**AI release host (2026-11-24):** Vercel project `saferu-website2026` (must be aligned before cutover — see launch readiness P0).

Related: `SAFERU_LAUNCH_READINESS.md`, `SAFERU_LAUNCH_CHECKLIST.md`, `SAFERU_RELEASE_BASELINE.md`

---

## Goals

1. Move public marketing + app traffic for `saferu.com` / `www.saferu.com` to the chosen Vercel Production project.
2. Preserve email deliverability (Resend / MX as applicable).
3. Preserve Stripe Checkout/webhook and auth callback URLs.
4. Keep a fast rollback path to Squarespace.

---

## Preconditions (block cutover until done)

1. Single Production project chosen and running the release-baseline build.
2. Launch checklist sections A–H complete on that host.
3. `NEXT_PUBLIC_APP_URL` prepared to become `https://www.saferu.com` (or chosen canonical).
4. Stripe webhook endpoint prepared for the canonical host.
5. Resend domain verification + DNS records inventory captured from Squarespace.
6. Written approval to change DNS (this document alone is not approval).

---

## 1. Required DNS changes (high level)

Exact record values come from the Vercel project **Domains** UI after adding `saferu.com` and `www.saferu.com`. Typical pattern:

| Host | Current (observed) | Future (typical Vercel) |
| --- | --- | --- |
| `saferu.com` | A → Squarespace (`198.185.159.*` / `198.49.23.*`) | A/ALIAS records Vercel provides **or** redirect-only to `www` |
| `www.saferu.com` | CNAME → `ext-sq.squarespace.com` | CNAME → Vercel-provided target (e.g. `cname.vercel-dns.com`) |

**Also preserve (do not delete blindly):**

- Resend / email DNS: DKIM (`resend._domainkey`), send subdomain MX/TXT, SPF/DMARC as currently used (`lib/email-config.ts` references Squarespace-hosted Resend records).
- Any Google Workspace / Microsoft 365 MX if used for `support@saferu.com` (inventory before edit).

---

## 2. Root domain and www configuration

**Recommended canonical:** `https://www.saferu.com`  
**Alternate:** apex canonical with `www` → apex redirect.

In Vercel Domains:

1. Add both `saferu.com` and `www.saferu.com`.
2. Set primary domain / redirect so only one canonical host serves content.
3. Confirm certificate issuance (Vercel ACME) after DNS propagates.

---

## 3. Existing Squarespace URL preservation

Before DNS cutover:

1. Export or inventory important Squarespace URLs (marketing pages, blog posts, legal pages if any).
2. Decide per URL: **301 to new path**, **retire**, or **keep temporarily** on a subdomain (e.g. `legacy.saferu.com`) if needed.
3. Prefer mapping brochure pages to Next routes (`/`, `/pricing`, `/about`, `/contact`, `/terms`, `/privacy`).

---

## 4. SEO and 301 redirects

1. After cutover, ensure apex ↔ www redirect is a single hop.
2. Add `robots.txt` and `sitemap.xml` on the Next app (currently absent — P2).
3. Implement 301 map for any Squarespace paths that had external backlinks.
4. Keep titles/meta consistent to avoid soft 404s.
5. Submit updated sitemap in Search Console after stabilization.

---

## 5. Email DNS preservation

1. Screenshot / export all DNS records from the current DNS host before edits.
2. Keep MX for human mailboxes unless intentionally migrating.
3. Keep Resend verification records; re-check Resend dashboard after any change.
4. Send test: password reset + support mailbox receive.

---

## 6. SSL certificates

- Vercel issues certificates automatically once DNS points correctly.
- Verify https on apex and www; no certificate warnings.
- HSTS already present on Vercel responses; Squarespace also sends HSTS — plan for continuity.

---

## 7. Authentication callbacks / app URL

Update Production env **at cutover** (not before DNS works):

- `NEXT_PUBLIC_APP_URL=https://www.saferu.com` (or chosen canonical)
- Redeploy so Checkout `success_url` / `cancel_url` and portal return URLs match.
- Confirm cookie/session behavior on both apex and www if both serve the app (prefer one canonical to avoid split sessions).

---

## 8. Stripe Checkout and webhooks

1. In Stripe Dashboard → Webhooks: add/update endpoint  
   `https://www.saferu.com/api/webhooks/stripe` (canonical).
2. Keep the previous Vercel URL webhook until cutover is proven, then disable the old endpoint.
3. Confirm `STRIPE_WEBHOOK_SECRET` matches the endpoint signing secret for that host.
4. Run a **test-mode** subscription + token-pack purchase against the canonical host after DNS settles.
5. Do **not** change product prices during cutover.

---

## 9. Sitemap and robots.txt

Before or at cutover:

1. Add `app/robots.ts` / `app/sitemap.ts` (or static equivalents).
2. Allow public marketing pages; keep admin/`pio-tool` out of sitemap if desired.
3. Verify `https://www.saferu.com/robots.txt` and `/sitemap.xml` after deploy.

---

## 10. Post-launch verification (T+0 to T+48h)

- [ ] `dig` / Resolve-DnsName shows Vercel targets for www (and apex strategy).
- [ ] `curl -I https://saferu.com` and `www` show Vercel (not Squarespace).
- [ ] Homepage, pricing, signup, login work.
- [ ] Stripe checkout + webhook delivery succeed.
- [ ] Password reset email delivers.
- [ ] Graphic Studio + Press Center smoke on paid test account.
- [ ] No mixed Squarespace/Vercel content for same paths.
- [ ] Error/uptime and Stripe webhook failure rate monitored.

---

## 11. Rollback to Squarespace

If cutover fails:

1. Revert DNS A/CNAME records to the pre-cutover Squarespace values (from the saved inventory).
2. Wait for TTL (current www CNAME TTL observed ~3600s; apex A TTL ~14400s — plan up to several hours).
3. Confirm `Server: Squarespace` again.
4. Leave Vercel app running on `*.vercel.app` for debugging.
5. Re-point Stripe webhook to the still-working Vercel URL if canonical host is broken.
6. Communicate status to any pilot customers using the domain.

**Do not cancel Squarespace** until the Vercel cutover has been stable for an agreed period.

---

## Cutover sequence (when authorized)

1. Freeze nonessential deploys.
2. Align Production project + env (`NEXT_PUBLIC_APP_URL` staged).
3. Add domains in Vercel; obtain required DNS values.
4. Lower TTLs in advance if possible (optional, 24–48h prior).
5. Apply DNS changes.
6. Wait for certificates + propagation.
7. Switch `NEXT_PUBLIC_APP_URL` + redeploy.
8. Switch Stripe webhook to canonical URL; verify events.
9. Run post-launch verification.
10. Enable Squarespace 301s or disconnect hosting only after stability window.

---

## Explicit non-actions (until authorized)

- Do not modify DNS now.
- Do not cancel Squarespace.
- Do not change live Stripe pricing.
- Do not announce public launch until checklist + cutover verification pass.
