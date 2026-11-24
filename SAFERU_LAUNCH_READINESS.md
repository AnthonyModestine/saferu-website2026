# SaferU Launch Readiness Audit

**Date:** 2026-11-24  
**Scope:** Commercial launch readiness (customer journey, payments, security, legal, domain).  
**Method:** Code review of this repository + live HTTP/DNS checks. No DNS, Stripe, AI, or deployment changes. No paid API calls. No real Stripe charges.  
**Related:** `SAFERU_RELEASE_BASELINE.md`, `SAFERU_LAUNCH_CHECKLIST.md`, `SAFERU_DOMAIN_TRANSITION.md`

---

## Executive summary

| Area | Verdict |
| --- | --- |
| 1. Overall launch readiness | **Not ready for public SaferU.com cutover.** Suitable for continued private testing on Vercel once project/deployment alignment is fixed. |
| 2. Critical blockers | **P0:** Intended site `saferu-backend` ≠ project that received today’s AI Production release (`saferu-website2026`). Dual-project risk. |
| 3. Payment / subscription | **Mostly ready in code** (dynamic Checkout prices match UI; paid gate via Stripe `active`/`trialing`; webhook signature + idempotency present). Must confirm Production webhook secret and end-to-end test checkout in test mode. |
| 4. Security | **Acceptable baseline** (session gates, CSP headers, rate limits, local-preview locked to `NODE_ENV=development`). Gaps: no email verification; local webhook secret empty (Production must be confirmed in dashboard). |
| 5. Customer experience | **Core paths exist** (signup → subscribe → Press Center → settings/logo → portal). Gaps: dual URLs confuse testing; no email verification; multi-user not offered; manual AI/legal review still required. |
| 6. Legal / trust | **Terms + Privacy present** with AI review duty, ownership, refund/cancel language, `support@saferu.com`. Not a legal review — operator should confirm currency with counsel. |
| 7. Domain transition | **Documented, not executed.** Public DNS still Squarespace. Safe to keep until explicitly authorized. |
| 8. Recommended next actions | Align `saferu-backend` with the AI-optimized release (or designate one Production project); verify Stripe webhook + `NEXT_PUBLIC_APP_URL` on that project; run checklist; then plan DNS cutover. |

---

## 1. Intended website verification

| Property | `saferu-backend` | `saferu-website2026` (this repo’s linked project) |
| --- | --- | --- |
| Public alias | https://saferu-backend.vercel.app/ | https://saferu-website2026.vercel.app/ |
| Latest Production deploy (at audit) | `dpl_9UdmmxNAEVBsLY9Gyz8FynpZXYTs` — **~2 days old** (2026-11-22) | `dpl_6isbZ7JXnvgf6PrdJiws8xHifZ5t` — **2026-11-24** (AI release + defect fixes) |
| HTTP (home / pricing / pio-tool) | `200` — publicly reachable | Deployment URLs previously showed Vercel SSO; project alias also serves app |
| Approved AI env vars (`SAFERU_AI_*`) | **Not confirmed on this project** in this audit | **Present on Production** (set 2026-11-24) |
| Code comments / email diagnostics | Explicitly reference `saferu-backend` (`lib/email-config.ts`) | Local `.vercel/project.json` links here |

### Finding — P0 — Dual Production project misalignment

- **Description:** The operator’s intended commercial site is `https://saferu-backend.vercel.app/`, but the finalized AI configuration and 2026-11-24 Production deploy landed on the separate Vercel project `saferu-website2026`.
- **Evidence:** `vercel ls saferu-backend --prod` (latest Ready = Nov 22); `vercel inspect` / `vercel env ls` on linked project show AI flags and today’s deploy on `saferu-website2026`; email ops text points at `saferu-backend`.
- **Affected workflow:** Any test or launch assumption that “backend = latest AI” is false.
- **Business impact:** Customers or the operator may test the wrong build; AI quality/config regressions appear “missing” after release.
- **Recommended correction:** Choose **one** Production project (prefer consolidating to `saferu-backend` if that remains the business URL). Deploy the release-baseline commit there and set the same non-secret AI flags. Do **not** change DNS.
- **Effort:** S–M (deploy + env parity + smoke).
- **Paths:** `SAFERU_RELEASE_BASELINE.md`, `lib/email-config.ts`, Vercel projects `saferu-backend` / `saferu-website2026`.

### Public Squarespace site

- https://saferu.com / https://www.saferu.com still resolve to **Squarespace** (verified DNS + `Server: Squarespace`). Unchanged. Correct until cutover authorization.

---

## 2. Prioritized findings

### P0 — Critical launch blockers

#### P0-1 Dual Vercel Production projects (above)

#### P0-2 Confirm Stripe webhook is live on the **intended** Production project

- **Description:** Webhook handler refuses events if `STRIPE_WEBHOOK_SECRET` is unset. Token-pack credits depend on verified `checkout.session.completed`.
- **Evidence:** `app/api/webhooks/stripe/route.ts` returns 500 when secret missing; credits via `addTokenPack` only after signature verify + idempotent claim.
- **Affected workflow:** Additional credit purchases after checkout.
- **Business impact:** Paying customers may not receive purchased tokens; support load; chargebacks risk.
- **Recommended correction:** In Vercel (intended project) confirm `STRIPE_WEBHOOK_SECRET` is set for Production and Stripe Dashboard webhook points at `https://<intended-host>/api/webhooks/stripe`. Run a **test-mode** pack purchase end-to-end. Do not change Stripe product pricing.
- **Effort:** S.
- **Paths:** `app/api/webhooks/stripe/route.ts`, `lib/stripe-webhook-idempotency.ts`, `lib/products.ts`.

#### P0-3 Confirm `NEXT_PUBLIC_APP_URL` matches the intended customer origin

- **Description:** Checkout success/cancel and billing portal return URLs use `getAppBaseUrl()`. Wrong origin breaks post-payment redirects and email links.
- **Evidence:** `lib/app-url.ts`, `app/actions/stripe.ts` (`success_url` / `cancel_url`).
- **Affected workflow:** Subscribe → checkout → return to app.
- **Business impact:** Failed activation UX; abandoned carts; support tickets.
- **Recommended correction:** Set `NEXT_PUBLIC_APP_URL` to the intentional testing origin now (e.g. `https://saferu-backend.vercel.app`) and plan update to `https://www.saferu.com` only at cutover.
- **Effort:** S.
- **Paths:** `lib/app-url.ts`, `app/actions/stripe.ts`, `lib/stripe-portal.ts`.

---

### P1 — Should resolve before public launch

#### P1-1 No email verification at signup

- **Description:** Signup creates an account immediately; no verify-email step.
- **Evidence:** `app/api/members/signup/route.ts` returns 201 after `addFreeMember` with no verification token flow.
- **Affected workflow:** Registration / account integrity.
- **Business impact:** Typo emails, password-reset friction, weaker abuse controls.
- **Recommended correction:** Add verify-email before sensitive actions (or before subscribe).
- **Effort:** M.
- **Paths:** `app/api/members/signup/route.ts`, `app/sign-up/page.tsx`.

#### P1-2 Failed payment / `past_due` customer communication

- **Description:** Access is correctly denied when subscription is not `active`/`trialing`, but webhook only logs `invoice.payment_failed` — no in-app messaging or email path verified.
- **Evidence:** `lib/member-access.ts`; `app/api/webhooks/stripe/route.ts` (`invoice.payment_failed` → console.warn).
- **Affected workflow:** Renewal failure → feature lockout.
- **Business impact:** Silent churn; confused agencies.
- **Recommended correction:** Surface billing-issue UI + portal CTA; optional Resend notice.
- **Effort:** M.
- **Paths:** `lib/member-access.ts`, `app/api/webhooks/stripe/route.ts`, `app/pio-tool/*`, `app/account/page.tsx`.

#### P1-3 End-to-end commercial smoke (test mode)

- **Description:** Audit did not execute Stripe test transactions (restricted). Code looks coherent; live proof still required.
- **Evidence:** Restriction + dynamic `price_data` checkout.
- **Affected workflow:** Full purchase path.
- **Business impact:** Unknown integration gaps until exercised.
- **Recommended correction:** Follow `SAFERU_LAUNCH_CHECKLIST.md` in Stripe test mode on the intended host.
- **Effort:** S–M.
- **Paths:** `app/actions/stripe.ts`, `components/pricing.tsx`, `lib/products.ts`.

#### P1-4 Resend / password-reset deliverability on production mail domain

- **Description:** Password recovery depends on Resend; diagnostics warn about test sender limitations.
- **Evidence:** `lib/email-config.ts`, `app/api/members/forgot-password/route.ts`.
- **Affected workflow:** Forgot / reset password.
- **Business impact:** Locked-out paying customers.
- **Recommended correction:** Verify `saferu.com` in Resend, production `RESEND_FROM`, and send a test reset from the intended host.
- **Effort:** S.
- **Paths:** `lib/email-config.ts`, `app/api/members/forgot-password/route.ts`.

#### P1-5 Operator clarity: which URL to share with pilot agencies

- **Description:** Squarespace (public), `saferu-backend` (intended app), and `saferu-website2026` (AI release host) coexist.
- **Evidence:** DNS + Vercel project list.
- **Affected workflow:** Sales demos / pilot onboarding.
- **Business impact:** Wrong environment demos; false bug reports.
- **Recommended correction:** Single written “pilot URL” after P0-1; keep Squarespace as public brochure until cutover.
- **Effort:** S.

---

### P2 — Post-launch improvements

| ID | Description | Evidence | Effort |
| --- | --- | --- | --- |
| P2-1 | No `robots.txt` / `sitemap` in app for SEO cutover | Glob found none | S |
| P2-2 | Single-user Press Center only | Pricing FAQ / Terms | Product decision |
| P2-3 | Volunteer discount is manual verify + refund workflow | `components/volunteer-pricing-modal.tsx`, Terms | M |
| P2-4 | Checkout uses ad-hoc `price_data` (not Stripe Price IDs) — harder Dashboard analytics | `app/actions/stripe.ts` | M |
| P2-5 | Middleware deprecation warning (Next “proxy”) | Build logs | S |
| P2-6 | Tip-anonymity UI control still missing on Press forms | Prior release baseline | S |

---

### P3 — Future opportunities

| ID | Description |
| --- | --- |
| P3-1 | Multi-seat agency accounts |
| P3-2 | Invoice / PO billing automation |
| P3-3 | Richer billing dunning + grace period |
| P3-4 | Consolidate experimental AI flags into a single operator dashboard (keep disabled) |

---

## 3. Customer journey audit (summary)

| Step | Status | Notes |
| --- | --- | --- |
| Homepage / messaging | Present | Next app marketing + Content Library positioning |
| Pricing | Present | Free + Press Center $99/mo / $999/yr + token packs; aligns with `lib/products.ts` |
| Registration | Works in code | Agency + department type; **no email verify** |
| Email verification | Missing | P1-1 |
| Login / password recovery | Present | Rate-limited; depends on Resend |
| Onboarding / agency profile | Present | Settings + agency context |
| Logo upload | Present | Settings logo → Graphic Studio / PDF use |
| Stripe checkout | Present | Hosted + embedded paths; session required for portal |
| Subscription activation | Present | Live Stripe query `active`/`trialing` |
| Credits | Present | 100k monthly + packs; reserve/settle |
| Extra credits | Present | Webhook-dependent |
| Renewals / cancel | Portal | Customer portal; cancel stops renewals per Terms |
| Failed payment | Hard deny access | Messaging weak (P1-2) |
| AI features | Present | Behind paid/trial gates |
| Save / download | Present | Save routes do not charge tokens |
| Account management | Present | `/account`, portal, delete account |
| Support | Present | `support@saferu.com`, `/contact`, PIO help |
| Mobile | Partial | Responsive components; full device QA still manual |
| Admin | Present | Separate admin login + tickets |

---

## 4. Commercial / Stripe readiness

**Displayed vs coded pricing (aligned):**

| Product | UI / FAQ | `lib/products.ts` |
| --- | --- | --- |
| Monthly | $99/month | `9900` cents |
| Annual | $999/year | `99900` cents |
| Monthly tokens | 100,000 | `tokens: 100_000`, `MONTHLY_TOKEN_QUOTA` |
| Packs | $10 / $20 / $50 | 25k / 50k / 125k tokens |

**Verified in code:**

- Checkout requires Stripe configured; attaches `memberEmail` metadata.
- Webhook: signature required; idempotent event claim; token packs credited once.
- Subscription entitlement: Stripe API `active` or `trialing` only (`lib/member-access.ts`).
- Portal: session email → Stripe customer (no client-supplied customer id).
- Local preview paid bypass: **development + localhost only**.

**Not verified in this audit (restricted):** live vs test key mode on `saferu-backend`; Stripe Dashboard price catalog (app uses `price_data`); webhook endpoint registration; real checkout.

**Risk:** Creating prices via `price_data` means Dashboard “Products” may not mirror site pricing for reporting — operational, not a customer overcharge bug if UI and `products.ts` stay in sync.

---

## 5. Security readiness

| Control | Assessment |
| --- | --- |
| Member auth on PIO APIs | Present (`getMemberSession` / `requireGraphicStudioAccess`) |
| Subscription enforcement | Present (403 without paid/trial) |
| Admin separation | Separate admin login surface |
| Rate limiting | Auth + PIO routes |
| Upload / CSP | CSP headers observed on `saferu-backend` responses; Stripe/OpenAI allowlisted |
| Webhook security | Signature verify + idempotency |
| Credit manipulation | Reserve/settle; paid gate; packs need signed webhook |
| Secrets | Must remain in Vercel only; never commit |
| Deployment exposure | `saferu-backend` is publicly reachable (expected for pilot URL); Squarespace remains public brochure |

**Prioritized vulnerability-class issues:** missing email verification (account quality); webhook misconfiguration would break credits (ops); dual project increases mis-deploy risk. No speculative crypto redesign recommended.

---

## 6. Legal / customer trust

Present under `/terms` and `/privacy` (app routes):

- Terms of Service (subscription, auto-renew, refunds, AI accuracy / human review duty, content ownership, volunteer pricing, support email).
- Privacy Policy with support contact.
- Account UI restates no refund on delete.
- Help / contact: `support@saferu.com`.

**Gaps / operator actions (not invented legal text):**

- Confirm policies are current and counsel-reviewed before public marketing claims.
- Ensure pricing page cancellation language matches Terms.
- At cutover, ensure Squarespace legal pages either redirect to app policies or are retired intentionally.

---

## 7. Domain transition readiness

See `SAFERU_DOMAIN_TRANSITION.md`. **Not executed.** Public traffic remains on Squarespace. Vercel may list domain aliases without public DNS pointing there yet.

---

## 8. AI configuration note

AI architecture/prompts were **not** modified in this audit.  
Latest approved AI Production flags were applied to **`saferu-website2026`**, not proven on **`saferu-backend`**. Treat AI parity as part of P0-1 before claiming “latest optimized production” on the intended URL.
