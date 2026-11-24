# SaferU Release Baseline

**Status:** AI optimization complete — no further AI architecture or prompt changes unless a specific defect is identified.  
**Date:** 2026-11-24  
**Branch at release:** `staging/ai-lean-v2`  
**Focus going forward:** manual product testing, launch preparation, customer acquisition, business growth.

---

## 1. Successful production deployment

| Field | Value |
| --- | --- |
| Deployment ID | `dpl_6isbZ7JXnvgf6PrdJiws8xHifZ5t` |
| Deployment URL | https://saferu-website2026-qxwn5dhug-anthonys-projects-304858b5.vercel.app |
| Stable project alias | https://saferu-website2026.vercel.app |
| Inspect | https://vercel.com/anthonys-projects-304858b5/saferu-website2026/6isbZ7JXnvgf6PrdJiws8xHifZ5t |
| Target | Production |
| Created | 2026-11-24 ~14:41 EST |
| Build | Next.js 16.0.10 — Ready |

**AI path shipped:** lean-image-v2 + autonomy default, original research prompt, existing writing config, native AI typography, agency voice memory, evidence-based QA, tip-line / claim grounding, fail-closed safety validation.

**Final defect corrections included in this baseline:** Community Request tip-line preservation, three-state tip anonymity grounding, Spanish tip-line terminology, research/image phone-text conflict scrub, event quality-gate missing-review retry, after-event draft labeling.

---

## 2. Production environment configuration (no secrets)

Set on Vercel **Production** (values only; never commit secrets):

### Required AI flags

```
SAFERU_AI_PRODUCTION_IMAGE_LEAN=1
SAFERU_AI_PROMPT_MODE=lean
SAFERU_AI_IMAGE_VARIANT=autonomy
```

### Keep disabled / baseline

```
SAFERU_AI_PROFESSIONAL_WRITING=0
SAFERU_AI_PROFESSIONAL_EDITORIAL=0
SAFERU_AI_CREATIVE_DIRECTION=0
SAFERU_AI_STYLE_GUIDANCE=0
SAFERU_AI_OPTIMIZED_IMAGE_PROMPT=0
SAFERU_AI_TEXT_FREE_ARTWORK=0
SAFERU_AI_IMAGE_EXPERIMENT=baseline
SAFERU_AI_LEAN_PROMPTS=0
SAFERU_AI_CREATIVE_STRATEGIST=0
SAFERU_AI_ADAPTIVE_CREATIVE_SHADOW=0
SAFERU_AI_ALLOW_QA_FAIL_OPEN=0
SAFERU_AI_DEV_QA_FAIL_OPEN=0
SAFERU_AI_QA_STRONG=0
SAFERU_AI_PROFESSIONAL_VISUAL_QA=0
SAFERU_AI_PRESS_EXPERIMENT=baseline
SAFERU_AI_PRESS_PLAN=0
SAFERU_AI_PRESS_GATE_STRONG=0
SAFERU_AI_PRESS_DRAFT_STRONG=0
SAFERU_AI_SPANISH_REVIEW=0
```

### Infrastructure secrets (names only — values in Vercel)

- `OPENAI_API_KEY`
- `DATABASE_URL` / Postgres connection
- Auth / session secrets
- Stripe keys (`STRIPE_*`)
- Storage / blob credentials as already configured

Canonical helper: `recommendedProductionAiEnv()` in `lib/ai-config/production.ts`.

---

## 3. Rollback procedure

**Previous stable Production deployment (immediate prior Ready prod):**

- URL: https://saferu-website2026-68qnodx9n-anthonys-projects-304858b5.vercel.app  
- Age at release: ~2 days before `dpl_6isbZ7JXnvgf6PrdJiws8xHifZ5t`

**How to roll back (Vercel Dashboard — preferred):**

1. Open the SaferU project → Deployments → Production.
2. Locate `saferu-website2026-68qnodx9n-anthonys-projects-304858b5` (or another known-good Ready deployment).
3. Use **Promote to Production** / Instant Rollback on that deployment.
4. Confirm the Production alias points at the restored deployment.
5. Spot-check Graphic Studio generate + Press Center with a test account.

**CLI alternative (when needed):** promote the prior deployment ID via Vercel CLI / dashboard; do not change DNS.

**Do not** change DNS, Stripe, or deployment protection as part of a routine AI rollback.

---

## 4. Domain resolution (verified 2026-11-24)

| Host | Public DNS | HTTP behavior |
| --- | --- | --- |
| `saferu.com` | A → Squarespace IPs (`198.185.159.*` / `198.49.23.*`) | `301` → `https://www.saferu.com/` — **Server: Squarespace** |
| `www.saferu.com` | CNAME → `ext-sq.squarespace.com` | `200` — **Server: Squarespace** |
| Vercel deployment URL | `*.vercel.app` | Vercel |

**Verdict:** Public internet traffic for saferu.com / www.saferu.com still resolves to the **existing Squarespace public website**, not the new Next.js deployment.

**Note:** The Vercel project lists `saferu.com` / `www.saferu.com` as deployment aliases. That does **not** change public DNS until nameservers/records are updated. DNS was **not** modified for this release.

---

## 5. Unauthorized public access protection (verified)

| Check | Result |
| --- | --- |
| Deployment URL without auth | `302` → Vercel SSO (`vercel.com/sso-api?...`) |
| `X-Robots-Tag` | `noindex` |
| App-level PIO routes | Member session required; unpaid users get `403` (subscription/trial) |
| Graphic Studio routes | `requireGraphicStudioAccess` (session + paid/trial) |

**Verdict:** The new Vercel Production deployment is protected from casual unauthorized public browsing via Vercel deployment protection (SSO). App features remain behind member auth and subscription/trial gates.

DNS, domain settings, Stripe, and deployment protection were **not** modified for this baseline.

---

## 6. Remaining manual customer workflow tests

Perform on the protected Production URL (or Preview) before any public SaferU.com cutover:

1. Sign in with the designated test account; confirm unpaid/anonymous access is blocked.
2. Graphic Studio: research → approve copy → generate **with agency logo** → revise → save → download (desktop + mobile).
3. Graphic Studio: generate **without** logo; confirm no false “missing logo” failure.
4. Press package: tip line with **unspecified** anonymity — no “anonymous” or “not anonymous” wording.
5. Press package: tip line with **explicit non-anonymous** — anonymity language only if relevant and authorized.
6. Community Request: tip line + timeframe + what-to-look-for present; 911 does not replace tip line.
7. Spanish translation of a tip-line post — prefer `línea de información` (not `línea de consejos`).
8. Event campaign: generate posts; confirm thank-you / post-event drafts are marked for after-event review.
9. Credits: successful generation deducts once; failed generation refunds reserved credits; internal image correction does not double-charge.
10. Subscription / account settings and checkout flows still behave as expected (no Stripe setting changes).

---

## 7. Experimental AI capabilities (code retained, flags off)

Keep available for future evaluation; **do not enable in production** without a controlled test:

| Capability | Flag(s) | Production |
| --- | --- | --- |
| Creative strategist | `SAFERU_AI_CREATIVE_STRATEGIST` | `0` |
| Lean research prompts | `SAFERU_AI_LEAN_PROMPTS` | `0` |
| Adaptive creative shadow | `SAFERU_AI_ADAPTIVE_CREATIVE_SHADOW` | `0` |
| Hybrid / text-free typography | `SAFERU_AI_TEXT_FREE_ARTWORK` | `0` |
| Professional writing | `SAFERU_AI_PROFESSIONAL_WRITING` | `0` |
| Professional editorial rewrite | `SAFERU_AI_PROFESSIONAL_EDITORIAL` | `0` |
| Phase 2 creative direction / style packs | `SAFERU_AI_CREATIVE_DIRECTION`, `SAFERU_AI_STYLE_GUIDANCE` | `0` |
| Optimized image lectures | `SAFERU_AI_OPTIMIZED_IMAGE_PROMPT` | `0` |
| Strong / professional visual QA variants | `SAFERU_AI_QA_STRONG`, `SAFERU_AI_PROFESSIONAL_VISUAL_QA` | `0` |
| Press experiment plans / strong models | `SAFERU_AI_PRESS_*` | baseline / `0` |
| Spanish bilingual review loop | `SAFERU_AI_SPANISH_REVIEW` | `0` |
| QA fail-open | `SAFERU_AI_ALLOW_QA_FAIL_OPEN`, `SAFERU_AI_DEV_QA_FAIL_OPEN` | `0` (never enable in prod) |

---

## 8. Known limitations and non-blocking technical debt

- Event quality gate can still omit a slot on the first pass; one quality-only retry covers the common failure (fail-closed if still incomplete).
- Press Center UI does not yet expose an explicit tip-anonymity control (API preserves three-state when supplied).
- Local JSON credit store lacks production Neon reservation finalization semantics; production DB path is authoritative.
- Full interactive browser desktop/mobile pass remains a manual checklist (deterministic smoke covered auth/credits/logo gates).
- Middleware → Next.js “proxy” migration warning remains (framework deprecation notice only).
- `baseline-browser-mapping` package age warning on build (non-blocking).
- Vercel project domain aliases for saferu.com exist while public DNS still points at Squarespace — keep this mismatch intentional until cutover is explicitly approved.
- Eval artifacts / blind-review ZIPs under the repo root are local validation archives, not runtime dependencies.

---

## 9. Policy for next work

- **Do not** restart AI architecture or prompt optimization.
- **Do** fix only demonstrated product defects.
- **Do not** connect public SaferU.com DNS to Vercel until explicitly approved after manual testing.
- **Do not** change Stripe billing settings as part of AI release work.
- Prefer business outcomes: product polish, launch readiness, customer acquisition, growth.
