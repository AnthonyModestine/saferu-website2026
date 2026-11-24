# SaferU Launch Checklist

Use this before inviting paying agencies or cutting over DNS.  
**Do not** change DNS, Stripe live settings, or AI architecture while working the list unless fixing a verified defect.

Related: `SAFERU_LAUNCH_READINESS.md`, `SAFERU_DOMAIN_TRANSITION.md`, `SAFERU_RELEASE_BASELINE.md`

---

## A. Project alignment (do first)

- [ ] Confirm Production project is **`saferu-backend`** (final hosting target).
- [ ] Confirm that project runs the release-baseline commit (includes final AI defect fixes).
- [ ] Confirm Production env includes approved AI flags (`SAFERU_AI_PRODUCTION_IMAGE_LEAN=1`, `PROMPT_MODE=lean`, `IMAGE_VARIANT=autonomy`; experimental flags `0`).
- [ ] Confirm `NEXT_PUBLIC_APP_URL` equals the intentional customer origin (`https://saferu-backend.vercel.app` now; `https://saferu.com` or `https://www.saferu.com` only at cutover).
- [ ] Confirm Google Workspace MX (`smtp.google.com`) inventory is saved before any DNS edit.
- [ ] Confirm `OPENAI_API_KEY`, Postgres, Resend, Stripe secret, Stripe webhook secret, blob/storage vars exist on that project.
- [ ] Document the pilot URL you will share (one URL only).

---

## B. Authentication & account

- [ ] Sign up as a new agency (PD / FD / local gov path).
- [ ] Sign in / sign out.
- [ ] Forgot password → email arrives → reset works.
- [ ] Weak password rejected; rate limits behave under repeated attempts.
- [ ] Note: email verification is currently absent — decide accept-for-launch vs block.

---

## C. Pricing & Stripe (test mode preferred)

- [ ] Pricing page shows $99 / $999 and 100,000 monthly tokens.
- [ ] Logged-in Checkout for monthly subscription completes in **test mode**.
- [ ] Return URL lands on checkout-success; Press Center unlocks (`active`/`trialing`).
- [ ] Annual path reachable and priced $999.
- [ ] Token pack purchase credits the expected amount once (webhook).
- [ ] Replay/duplicate webhook does not double-credit (idempotency).
- [ ] Customer portal: update card, view invoice, cancel renewal.
- [ ] After cancel at period end, access remains until period ends (Stripe status).
- [ ] Simulate failed renewal (`past_due`): AI tools blocked; Content Library still usable if product promise says so.
- [ ] Confirm live-mode keys are never used for local experimentation.

---

## D. Credits

- [ ] Fresh paid account shows ~100,000 monthly allowance.
- [ ] Graphic generate deducts; failed generate refunds reservation.
- [ ] Image correction does not double-charge.
- [ ] Save / download / copy do not deduct.
- [ ] Purchased packs remain after monthly reset (packs carry; monthly allotment does not).

---

## E. Core product workflows

- [ ] Agency settings: name, location, logo upload.
- [ ] Press release + social + talking points; human review cues visible when needed.
- [ ] Community / video request includes tip line when supplied.
- [ ] Events campaign generates; post-event drafts flagged for later review.
- [ ] Graphic Studio research → approve → generate (with logo) → revise → save → download.
- [ ] Spanish translate preserves phones and avoids “línea de consejos”.
- [ ] History / saved graphics accessible.

---

## F. Support, legal, trust

- [ ] `/terms` and `/privacy` load on the pilot host.
- [ ] Pricing FAQ cancel/refund language matches Terms.
- [ ] Contact / help show `support@saferu.com`.
- [ ] AI outputs show customer approval / verification expectations in product UI where applicable.
- [ ] Counsel review of Terms/Privacy marked complete (operator-owned).

---

## G. Admin & ops

- [ ] Admin login works; non-admin cannot access.
- [ ] Tickets / member lists behave; no cross-customer data leakage in spot checks.
- [ ] Email config diagnostics green (or known issues documented).

---

## H. Mobile & UX spot checks

- [ ] Signup, pricing, checkout return, Graphic Studio, Press Center usable on a phone viewport.
- [ ] No dead CTAs from homepage → pricing → sign-up → subscribe.

---

## I. Pre-cutover (Squarespace → Vercel)

- [ ] All sections A–H green on the intended Vercel host.
- [ ] Read `SAFERU_DOMAIN_TRANSITION.md` end-to-end.
- [ ] Explicit written approval to change DNS.
- [ ] Rollback owner + Squarespace re-enable plan named.

---

## J. Post-cutover (only after DNS approval)

- [ ] `saferu.com` / `www` serve Vercel app.
- [ ] SSL valid.
- [ ] Checkout + webhook + password reset on apex/www.
- [ ] Squarespace redirects or retirement plan executed.
- [ ] Monitor Stripe webhooks + error logs for 24–48h.
