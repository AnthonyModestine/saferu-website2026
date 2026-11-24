# SaferU Domain Transition Plan (Squarespace hosting → Vercel)

**Status:** Prepared for cutover — **do not execute DNS changes or cancel Squarespace** until you explicitly authorize it **and** commercial launch tests have passed.  
**Date updated:** 2026-11-24

## Final intended infrastructure

| Layer | Target |
| --- | --- |
| Primary website | `https://saferu.com` (canonical; `www` redirects to apex **or** apex → `www` — choose one before cutover) |
| Hosting | **Vercel** |
| Primary Vercel project | **`saferu-backend`** |
| Database | **Neon** |
| Payments | **Stripe** |
| AI | **OpenAI** |
| Squarespace | **Discontinued for website hosting** after a successful, verified transition |

**Today (pre-cutover):**

- Public traffic: Squarespace (`saferu.com` / `www.saferu.com`)
- App / pilot: `https://saferu-backend.vercel.app/`
- AI release (2026-11-24) was also deployed to project `saferu-website2026` — **align that release onto `saferu-backend` before cutover** (see `SAFERU_LAUNCH_READINESS.md` P0)

Related: `SAFERU_LAUNCH_READINESS.md`, `SAFERU_LAUNCH_CHECKLIST.md`, `SAFERU_RELEASE_BASELINE.md`

---

## Domain registration vs website hosting (verified)

These are **different** services:

| Concern | Current state (2026-11-24) | After successful cutover |
| --- | --- | --- |
| **Domain ownership / registration** | You own `saferu.com`. Keep the registrar account and renewals. (Vercel lists the domain as third-party; confirm the exact registrar login in your account inventory.) | **Unchanged** — do not transfer or let expire |
| **DNS nameservers** | Squarespace DNS: `ns01–ns04.squarespacedns.com` + NS1 (`dns*.p01.nsone.net`) | Either keep DNS at current DNS host and **only change A/CNAME for web**, **or** move DNS to Vercel/another DNS host — **email records must move with you** |
| **Website hosting** | Squarespace (`Server: Squarespace`; `www` → `ext-sq.squarespace.com`) | **Vercel** project `saferu-backend` |
| **Email (human inbox)** | MX → `smtp.google.com` (Google Workspace) | **Preserve MX** — do not point mail at Vercel |
| **Transactional email (Resend)** | App sends via Resend; DNS verification records must remain valid | Keep Resend domain verified; update any docs that said “add records in Squarespace” to the **active DNS host** |

**Preserve:** domain ownership, Google Workspace MX, existing Google/Microsoft verification TXT if still needed, Resend domain verification, Stripe account, Neon database, OpenAI org.

**Discontinue after success:** Squarespace **website hosting** (and related Squarespace web A/CNAME only). Do **not** cancel Squarespace until cutover is verified and a stability window passes.

---

## Application cutover inventory (what must change)

### A. Environment variables (Vercel → `saferu-backend` Production)

| Variable | Pre-cutover (pilot) | At cutover | Notes |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | `https://saferu-backend.vercel.app` | `https://saferu.com` **or** `https://www.saferu.com` (must match canonical) | Drives Checkout redirects, portal return, password-reset links (`lib/app-url.ts`) |
| `STRIPE_SECRET_KEY` | Keep | Keep | Live vs test separation unchanged |
| `STRIPE_WEBHOOK_SECRET` | Secret for webhook on current host | **New secret** if Stripe endpoint URL changes to `saferu.com` | Must match Dashboard endpoint |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Keep | Keep | |
| `OPENAI_API_KEY` | Keep | Keep | |
| Neon / `POSTGRES_*` / `DATABASE_URL` | Keep pointing at Neon | Keep | No host change required for DB |
| `RESEND_API_KEY` | Keep | Keep | |
| `RESEND_FROM` | e.g. `SaferU <noreply@saferu.com>` or `support@…` | Keep verified `@saferu.com` sender | Domain stays; DNS host may change |
| `SAFERU_AI_*` | Must match release baseline on **`saferu-backend`** | Same | See `SAFERU_RELEASE_BASELINE.md` |
| Blob / storage tokens | Keep | Keep | |

**Do not put secrets in git.** Set only in Vercel Production for `saferu-backend`.

### B. Authentication / session redirects

| Item | Source | Cutover action |
| --- | --- | --- |
| Password reset link | `getAppBaseUrl()` + `/reset-password?token=…` (`app/api/members/forgot-password/route.ts`) | Update `NEXT_PUBLIC_APP_URL` + redeploy |
| Member cookie sessions | Host-scoped cookies | Prefer **one canonical host** so apex/`www` do not split sessions |
| Local preview bypass | `NODE_ENV=development` + localhost only | No change |
| Admin login | Same origin `/admin/login` | Works once DNS points at Vercel |

No OAuth redirect URIs found beyond app-origin links; Stripe Customer Portal uses `return_url`.

### C. Stripe Checkout and webhooks

| Item | Current code | Cutover action |
| --- | --- | --- |
| Checkout success | `${appUrl}/pio-tool/checkout-success?session_id=…` (`app/actions/stripe.ts`) | Follows `NEXT_PUBLIC_APP_URL` |
| Checkout cancel | `${appUrl}/pio-tool` | Same |
| Billing portal return | `${appUrl}/account` (`lib/stripe-portal.ts`) | Same |
| Webhook path | `/api/webhooks/stripe` | Add/update Stripe endpoint: `https://<canonical>/api/webhooks/stripe` |
| Webhook auth | `STRIPE_WEBHOOK_SECRET` + signature verify | Rotate secret to match new endpoint; keep old endpoint until proven |
| Idempotency | `lib/stripe-webhook-idempotency.ts` | No code change |

### D. Email links and support addresses

| Item | Behavior | Cutover action |
| --- | --- | --- |
| Reset emails | Absolute URL from `NEXT_PUBLIC_APP_URL` | Env update |
| `mailto:support@saferu.com` | Hardcoded in UI/Terms/Privacy | **No change** (domain ownership preserved) |
| Resend From | `@saferu.com` | Keep; re-verify DNS if nameservers move |

### E. Internal / relative URLs

Most app navigation is relative (`/pricing`, `/pio-tool`, …) and **does not** need code changes when the domain changes.

Absolute URLs that **do** depend on env: Checkout, portal, password reset, SEO `metadataBase` / sitemap (see below).

### F. SEO settings (prepared in app)

| Item | Status | Cutover action |
| --- | --- | --- |
| `app/robots.ts` | Added — uses `NEXT_PUBLIC_APP_URL` | Deploy with correct env |
| `app/sitemap.ts` | Added — public marketing routes | Deploy with correct env |
| `metadataBase` in `app/layout.tsx` | Added — uses `NEXT_PUBLIC_APP_URL` with saferu.com fallback | Confirm canonical host |
| Squarespace → Next 301 map | Operator-owned inventory | Implement redirects for important old paths |
| Search Console | Google site verification TXT present on domain | Re-verify property on new host if required |

### G. Vercel project / DNS operations (operator)

1. Ensure **`saferu-backend`** has the release-baseline deployment + AI flags + Neon + Stripe + OpenAI.
2. In Vercel → `saferu-backend` → Domains: attach `saferu.com` and `www.saferu.com`.
3. Apply **only web** DNS changes from Vercel instructions; **leave Google MX intact**.
4. Set canonical redirect (apex ↔ www) in Vercel.
5. Update `NEXT_PUBLIC_APP_URL` → redeploy.
6. Point Stripe webhook at canonical URL; verify events.
7. After stability window, cancel Squarespace **website** hosting only.

---

## Recommended canonical host

**Recommendation:** Canonical `https://www.saferu.com` with apex `saferu.com` → 301 to `www`, **or** the reverse — pick one and set `NEXT_PUBLIC_APP_URL` to that exact origin (no trailing slash).

`lib/app-url.ts` already rejects localhost and non-HTTPS in production.

---

## Email preservation checklist

Before any DNS edit, export/screenshot:

- [ ] MX: `smtp.google.com` (priority 1) — **must remain**
- [ ] TXT: Google site verification, Microsoft `MS=…`
- [ ] Any SPF / DKIM / DMARC currently in DNS UI (inventory from Squarespace DNS panel — public TXT query may not list all)
- [ ] Resend dashboard: domain `saferu.com` status + required records
- [ ] Confirm `support@saferu.com` / `noreply@saferu.com` still deliver after web DNS change

---

## Rollback (hosting only)

1. Restore Squarespace web A/CNAME (and NS if you changed nameservers).
2. Keep `saferu-backend.vercel.app` running.
3. Point Stripe webhook back to the Vercel URL if needed.
4. Do not drop Neon, Stripe, OpenAI, or domain registration.

---

## Explicit non-actions until authorized

- Do **not** change DNS now.
- Do **not** cancel Squarespace now.
- Do **not** transfer the domain.
- Do **not** remove Google MX.
- Do **not** deploy cutover env (`NEXT_PUBLIC_APP_URL=https://saferu.com`) until DNS actually points at Vercel (or pilot remains on `saferu-backend.vercel.app`).
