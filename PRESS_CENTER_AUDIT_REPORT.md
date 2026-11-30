# Press Center Audit Report - FINAL

Date: 2026-11-28 (local) / 2026-11-29 UTC
Scope: Preview only (`saferu-commercial-validation.vercel.app`). No Production, no DB switch, no pricing changes, no member recreation. **AI Post Generator is out of scope** (excluded throughout).

> **Commercial testing is PAUSED.**
> **Final verdict (2026-11-29, section 14): CONDITIONAL GO as a release candidate. Code is committed (`917e849`), verified on Preview, and no Critical/High defect is open in the audited scope. It is NOT cleared to deploy to Production until the owner completes the Production release plan prerequisites (`SAFERU_PRODUCTION_RELEASE_PLAN.md`): Neon backup, migration window, Production env verification, and the manual acceptance items in section 11 that were not automated.**
>
> **Update 2026-11-29 (evening, section 18): RC `1a4a7d9` (login lockout). Preview `dpl_DixJ5Yks9AqaJtqpJRJ3yHqNTMQN` / hostHash `884539a08487`. Lockout live-verified. Preview ledger shows a `pack_purchase` +50k then translate settle; Stripe sandbox has no matching paid pack Checkout (optional card pay still open). CONDITIONAL GO for RC; NO-GO for Production until §18.8.**
>
> Sections 1-13 are the history of the audit and keep their original wording. **Section 14 onward supersedes them where they disagree** (for example "fixes are uncommitted", O-1, O-2, O-3 and the Preview deployId). **Section 18 supersedes sections 16 and 17.**

---

## 1. Launch-readiness verdict

**NOT launch-ready. Commercial testing stays paused.**

Why, stated plainly:

- **Known defects:** 1 Critical (P2-1) and 8 High defects were found and fixed (section 6). No open Critical/High defect is known (section 7).
- **Update 2026-11-29:** B-1 is now **verified live** (settle and abandon, section 13), D-2 split attribution is confirmed on the live ledger rows, and D-GS1 is confirmed live (one graphic = 10,000 tokens: 8,000 image + 2,000 caption; one revise = 8,000). A calibrated text-fidelity policy is wired in (section 12). Still unverified live: logo placement, and the new review-warning / no-charge branch. The "unverified" bullets that remain below were written before this update.
- **Unverified fixes (before the 2026-11-29 update):** the fixes deployed to Preview had not all been exercised through a live, ledger-metered run. B-1, D-2 and D-GS1 have since been verified (see the update above).
- **Graphic Studio live image generation** was not run in the original audit (cost decision). It has since been run once for generate and once for revise (section 12). Logo fidelity is still verified by code and unit tests only.
- **Fixes are uncommitted.** The working tree has many uncommitted and untracked files. The Preview build contains all of them; nothing is committed or tagged.
- **Open Medium items:** O-1 (history in shared `localStorage`), D-GS7 (no deterministic text check on graphics), and others in section 7.

What would flip the verdict: the manual acceptance tests in section 11 (at minimum items 1, 2, 3 and 4), a committed release candidate, and a decision on O-1.

## 2. Features audited vs in-scope

In scope: every Press Center tool, excluding AI Post Generator.

| Area | Route / API | Audited | How |
|---|---|---|---|
| Press release / full package | `/pio-tool/new`, `generate-all`, `generate-press-release` | Yes | Unit tests, real AI (12 scenarios), browser |
| Community / video request | `/pio-tool/community-post`, `generate-community-request` | Yes | Unit tests, real AI, browser |
| Event posts | `/pio-tool/events`, `generate-event-posts` | Yes | Unit tests, real AI, browser |
| Event cancellation | `/pio-tool/events/[id]/cancel`, `generate-event-cancellation` | Yes | Unit tests, real AI (lib). **Not browser-tested.** |
| Translate (Spanish) | `translate` | Yes | Unit tests, real AI (lib). **Not browser-tested.** |
| Customize message | `customize-message` (customize action only) | Yes | Unit tests, real AI (lib) |
| Holiday content API | `holiday-content` | Yes (messages only) | Unit tests, real AI (lib). Backgrounds untested. |
| PDF export | `lib/pdf-export.tsx` | Yes | Unit tests (8). **No browser print test.** |
| History / copy / save | `/pio-tool/history`, `lib/pio-history-store.ts` | Yes | Unit tests. Open: O-1. |
| Graphic Studio | `/pio-tool/graphics`, `/graphics/safety-tip`, `/saved-graphics`, `graphic-studio/*` | Yes (code + unit tests; prepare-message in browser) | **No live image generation.** |
| Token ledger / billing accounting | `pio-token-balances`, `pio-token-ledger` | Yes | Unit tests, live ledger reconciliation, browser balance check |
| Agency settings, voice memory, templates, help, exports, billing UI | various | **No** | Not audited |

Excluded as AI Post Generator: `/pio-tool/ideas`, `post-opportunities`, `generate-post-package`, and the customize route's `action: "generate"` branch. `holiday-content` was audited because it is a standalone API; its only UI caller today sits on the ideas page.

## 3. Tool-by-tool pass / fail matrix

"Before" = state when the audit began. "After" = current working tree / Preview.

| Tool | Before | After | Evidence level |
|---|---|---|---|
| Press release / generate-all | Guarded for empty output, D-1, D-2 | **PASS** | Unit, real AI 12/12, browser (desktop + mobile) |
| Community / video request | **FAIL (critical, P2-1)** | **PASS** | Unit, real AI (re-run), browser |
| Event posts | **FAIL (high, P2-3)** | **PASS** | Unit, real AI, browser (8 posts) |
| Event cancellation | PASS (latent) | **PASS** (open O-2: X over 280 chars hard-fails) | Unit, real AI (lib) |
| Translate | **FAIL (high, P2-5)** | **PASS** | Unit, real AI (lib) |
| Customize message (shorten) | PASS (latent) | **PASS** (open O-3) | Unit, real AI (lib) |
| Holiday content API | **FAIL (high, P2-6: always errored)** | **PASS (messages only)** | Unit, real AI (lib) |
| PDF export | **FAIL (high, P2-7: markup injection, placeholder text)** | **PASS (unit only)** | Unit only |
| History / copy / save | **FAIL (medium, P2-8)** | **PASS with open O-1** | Unit only |
| Graphic Studio: prepare-message | PASS (code) | **PASS** | Code, browser (200, 6.0k tokens) |
| Graphic Studio: generate / revise | **FAIL (high, D-GS1, D-GS2)** | **PASS (live, Preview, one generate + one revise; see section 12)** | Unit + live ledger-metered run |
| Graphic Studio: caption, save, saved, feedback | PASS / FAIL (D-GS8) | **PASS (code)** | Code, unit |
| Token ledger / refunds | **FAIL (P2, B-1)** | **PASS (unit + live, section 13)** | Unit (`ledger refund` test), live settle + abandon on Preview |
| Agency settings, voice memory, templates, billing UI | Not audited | **Not audited** | None |

## 4. Real AI test results

**12 of 12 press scenarios PASS after retest.** Method: real OpenAI through `generateMultiOutput()` (`scripts/ai-eval/press-audit-smoke.ts`), lib-only: no auth, no DB, no ledger. Results: `tmp-iso/press-audit/_matrix-results.json`.

Honest caveats on the 12/12:

- First run: **9 PASS / 3 FAIL.** The three failures were `pd-shooting-detailed` (degenerate community request; wrong tip number), `pd-missing-person` (invented gender) and `pd-crime-prevention` (corrupted Facebook post; implied investigation).
- After fixes, **only those three were re-run** (all PASS). The other nine are from the original run and were **not** re-run after the later changes.
- The results file records `retestedAt` and `previousVerdict` per retested scenario.
- Two event scenarios (`lg-community-event`, `lg-event-cancel`) were skipped in the matrix. Events and cancellation were covered by `press-tools-smoke.ts` (below).
- The harness has since been changed (scenario-matched agency names, `investigationOngoing=false` for notices). That applies to future runs only.

Remaining warnings (non-failing): the ISO dateline "2026-11-28" in 4 of 12 drafts; boilerplate "investigation ongoing" in non-investigative drafts (partly harness); some QA revision notes inaccurate or unintelligible to a PIO; low-information copy stated as fact.

Per-tool real AI (lib-level, `press-tools-smoke.ts`): community request PASS after the P2-1 fix (the first run failed); event posts PASS (5.8k tokens); event cancellation PASS (0.6k); translate PASS; customize `shorten` PASS; holiday messages PASS after the P2-6 fix (the first run failed with OpenAI 400).

**Not live-tested:** X / Nextdoor / Email channels, a full multi-post event campaign, `thank_you` stage, translate `contentType: "event"`, the Spanish review pass, customize modes other than `shorten`, holiday backgrounds, and all Graphic Studio image generation.

## 5. Browser E2E results

Playwright, headless Chromium, Preview alias, member `press-qa@saferu.com`. Script `tmp-iso/_browser-e2e.mjs`; results `tmp-iso/press-audit/_browser-e2e.json`; screenshots in `tmp-iso/press-audit/browser-shots/`. `a@saferu.com` was not used.

| # | Flow | Result |
|---|---|---|
| 1 | Sign in | PASS |
| 2 | Token balance visible (`/account`, `/pio-tool/settings`) | PASS |
| 3 | `/pio-tool/new` with rough notes: loading state, 1,133 chars shown, "SaferU reviewed" banner, Copy works (about 7.0k tokens) | PASS |
| 3b | Contradictory notes | PASS (partial). No review notes appeared (B-2), so review-notes rendering was not exercised. |
| 4 | `/pio-tool/community-post` (745 chars, no street number leaked, about 7.1k tokens) | PASS |
| 5 | `/pio-tool/events` create + generate (8 posts, no raw placeholders, about 12.3k tokens) | PASS |
| 6 | `/pio-tool/graphics/safety-tip` prepare-message (6.0k tokens) | PASS (prepare only; no image generation) |
| 7 | Mobile 390x844 `/pio-tool/new`, full generate, no overflow | PASS |
| 8 | Balance after: UI matches API; ledger rows labeled per action | PASS |

**Not covered in the browser:** insufficient-token modal and checkout return, PDF export download, Spanish translate, event cancellation, Graphic Studio generate / revise / save, history page, saved graphics, agency settings, voice memory, templates.

No P0 or P1 UX bug was found. B-3 (Vercel Live script blocked by CSP) is a Preview-toolbar artifact only.

## 6. Defects discovered and resolved

All fixes are in the working tree (uncommitted) and in the current Preview build.

| ID | Sev | Defect | Resolution |
|---|---|---|---|
| P2-1 | **Critical** | Community request returned only "call 911 + tip line" and was **charged**. | `reconcileAssistanceRequest` and `assistanceRequestIsSubstantive`; bare safety lines are rejected as unusable. Live re-verified. |
| B-1 | High (billing accounting) | Reservations debit monthly first, but the unused part was refunded to **packs**. Packs inflated and monthly showed exhausted early. Totals stayed correct. | `atomicRestoreReservationCredit` restores the same buckets the reservation consumed. Test `refunds on abandon...` now asserts monthly 100,000 and packs 0 after release. **Unit-verified only.** |
| D-GS1 | High (billing) | Graphic generate settled about 0.4k (caption only) instead of the 8k image estimate. Revenue leak. | `graphicGenerateSettleTokens`. No price constants changed. Members will now pay about 8.4k per graphic; review this. |
| D-GS2 | High (UX) | Raw QA/internal errors ("OPENAI_API_KEY missing") shown to customers. | Safe customer messages that say "not charged" and give a next step. |
| P2-2 | High | Paragraph breaks stripped and false review note whenever no incident date was supplied. | Untouched text returned when no date was replaced. |
| P2-3 | High | Event posts `needs_human_review` (zero posts) was charged. | Usable-content guard and abandon. |
| P2-4 | High | Withheld community request charged; wrong UI message. | Abandon, 422 with the reason, "not charged". |
| P2-5 | High | Translate clipped long text but charged as complete. | `TRANSLATE_MAX_TOKENS = 3000`; reject a truncated completion; 400 on over-limit input. |
| P2-6 | High | Holiday API always failed (OpenAI 400). | Prompt states the JSON shape. |
| P2-7 | High (security) | PDF export: unescaped HTML in `document.write`; placeholders printed on public documents. | `escapeHtml`, `safeImageUrl`, empty fields omitted. |
| D-1 | Medium | Release date used as the incident date. | Prompt rule plus soft check. Held across 12/12 real-AI runs. |
| D-2 | Medium | `ai_settle` rows showed the wrong monthly/pack split. | Settle uses the reservation's recorded split. Historical rows not rewritten. |
| D-GS3, D-GS4 | Medium | Empty image settled; missing logo dropped silently. | Output guard; `logoApplied` / `logoWarning` shown in the UI. |
| D-GS5, D-GS6, D-GS8 | Medium (security) | Logo path traversal; SSRF via client logo URL; cross-member graphic overwrite. | Path containment; Blob-host allowlist; ownership checks. |
| P2-8 | Medium | History dated in UTC; quota error lost the newest draft. | `localDateString`; drop oldest and retry. |
| Billing bug in `generate-all` | Medium | A DB error in session logging after settle returned 500 with the charge final. | Session logging is non-fatal. |
| D-GS9, P2-9, P2-10 | Low | Raw save errors; no route-level empty checks; compile error. | Fixed. |
| Stale ledger test | Test only | `pio-token-ledger.test.ts` still expected `packs === 55_000` after the B-1 change (5,000 refunded to packs + 50,000 purchase). With B-1 the correct value is 50,000. | Assertion corrected to 50,000. This was a test expectation error, not a product bug. |

## 7. Outstanding defects by severity

**Critical: none known.**
**High: none known as confirmed open defects.** High-risk items that are *unverified* (not defects, but not cleared):

| Item | Why it matters |
|---|---|
| ~~U-1: B-1 fix not verified on a live settle~~ | **Closed 2026-11-29:** verified live on Preview, settle and abandon (section 13). |
| ~~U-2: Graphic Studio live generation and the D-GS1 charge change~~ | **Mostly closed 2026-11-29:** one live generate (10,000 tokens) and one revise (8,000) on Preview (section 12). **Still unverified live:** logo placement (no agency logo was supplied) and the new review-warning / no-charge path (no natural failure occurred). |
| U-3: Fixes uncommitted | The release candidate is not reproducible from git. |

**Medium**

| ID | Issue |
|---|---|
| O-1 | `pio_history` is in plain `localStorage`, not member-scoped and not cleared on sign-out. On a shared agency computer the next member sees the previous member's drafts. **Open. Needs a member-scoped key and clear-on-sign-out.** |
| D-GS7 | **Mitigated 2026-11-29 (section 12):** a calibrated programmatic diff of the QA read-back against the approved copy is now wired into QA (`diffApprovedText`, `toInspection`). Residual risk: it compares against the QA model's *transcription* (`gpt-4o-mini`), not pixels, so a transcription error can still produce a false alarm (handled softly) or the model can still autocorrect (prompted not to). Not yet exercised on a real failing image. |
| B-2 | Contradictory facts produce a draft with zero review notes, labelled "SaferU reviewed". |
| O-2 / O-3 | X cancellation over 280 chars hard-fails with no retry; event customize on X cuts at 280 mid-sentence. |
| G-2 | Agency settings, voice memory, templates, billing UI not audited. |
| Cost exposure | Reduced 2026-11-29: text-only failures no longer trigger up to 3 regenerations (one auto-revise, then deliver with warning). Other defect types still allow up to about 12 paid provider calls per blocked graphic with no revenue; still no per-member daily cap on failed generations. A materially-wrong-text delivery is now uncharged by design (revenue-neutral, provider cost is ours). |
| GS-1 | Revise sends the stale approved headline/message to QA. If a customer asks to *change wording*, the revision is judged against the old copy and a confirmed mismatch is rejected (not charged, graphic unchanged). Safe but may block intentional rewording. |
| GS-2 | The QA read-back model is `gpt-4o-mini`; accuracy of its transcription caps how much the programmatic diff can prove. Consider a stronger vision model for the read-back only. Pricing/config not changed. |
| GS-3 | The harness (and any API client) must re-encode large PNGs to JPEG before revise; raw 2.98 MB PNGs get 413 (no charge). UI already does this. |

**Low / Info:** D-3 (timezone-naive release date), ISO dateline in 4 of 12 drafts, O-4 (stale "1 credit" copy), O-5, O-6 (holiday partial results charge flat), O-8 (untested channels/modes), B-3, rate limiting and concurrent-generation token races untested.

**Optional / not blocking:** holiday backgrounds (untested, optional feature).

## 8. Token accounting reconciliation (including B-1)

**Member `a@saferu.com`** (Preview hostHash `884539a08487`, not Production `d9e5e04eb3dd`). Read-only GET on the new deployment:

| Time (UTC) | Kind | Delta | Balance after |
|---|---|---|---|
| 00:17:40 | admin_debit (simulated exhaustion) | -78,000 | 0 |
| 00:48:02 | pack_purchase | +50,000 | 50,000 |
| 00:54:02 | ai_settle `generate_all_package` | -7,132 | 42,868 |
| 00:55:18 | ai_settle `generate_all_package` | -11,200 | 31,668 |

- **Confirmed on the current deployment: remaining 31,668** (monthly 0, packs 31,668, ledgerCount 4). Unchanged since before the deploy. Nothing was debited, credited or refunded in this pass.
- 50,000 - 7,132 - 11,200 = 31,668. Both 20,000-token reservations are finalized; no `ai_refund`, held or orphan rows. Both settled amounts come from real OpenAI usage, so neither is a "charged without an AI call" case.
- The two `ai_settle` rows carry the old wrong split (D-2: monthly = used, packs = 0). **Not rewritten.** Balance totals are correct.
- Whether either of those two runs gave an unusable draft cannot be proven from the ledger. The maximum defensible goodwill refund would be 7,132 or 11,200 (18,332 for both). **No refund was made; it needs user approval via the admin credit path.**

**B-1 explained.** A reservation debited monthly first, but the unused part was credited back to packs. Totals were exact, but the split drifted: packs grew while monthly showed fully used. Monthly resets each month, so the pack inflation would be permanent. Fix: refund to the bucket(s) consumed. Test: after reserve then release, `monthlyRemaining` is 100,000 and `packs` is 0; after adding a 50,000 pack, `packs` is 50,000 and `remaining` is 150,000.

**press-qa pack inflation (documented, not rewritten).** During E2E, B-1 inflated `press-qa@saferu.com` packs mid-run (observed 221,268 against an expected 200,000 less actual pack spend). **Nothing was silently rewritten.** Current state on the new deployment: monthly used 100,000 of 100,000, packs 189,632, remaining 189,632. Total remaining equals 300,000 minus the ledger-metered spend (110,368), so the total is correct. Because monthly is fully used and 10,368 above that came from packs, 189,632 is also what a correct split would give, so **no residual inflation is visible in the current numbers.** I cannot see per-bucket history from the endpoint, so this is arithmetic, not proof. **Recommendation:** if an admin wants a clean audit trail, review `press-qa` ledger rows against `monthly_used` / `packs` and apply an explicit, labeled admin adjustment only if they disagree. No restore is recommended on the totals alone.

## 9. AI testing expenses and token usage on press-qa

Ledger-metered (press-qa, Preview): 300,000 at start to 189,632 at end = **110,368 tokens** across 13 AI settles (ledgerCount 14 includes the initial grant).

| Action | Approx tokens per run |
|---|---|
| Press release / generate-all | 7.0k (3 runs) |
| Community / video request | 7.1k |
| Event campaign (8 posts) | 12.2k to 12.4k (3 runs) |
| Safety graphic prepare-message | 6.0k |

Not ledger-metered (lib-level, outside the ledger): 12 press-scenario runs plus 3 re-runs (visible output about 3,622 tokens; prompt and QA passes unmeasured), the earlier single smoke run, and `press-tools-smoke.ts` (community about 6.7k, events 5.8k, cancellation 0.6k; translate, customize and holiday do not report usage). **USD cost was not measured.** No Graphic Studio image was generated, so no image cost was incurred. `a@saferu.com` was not used for AI testing. Refill `press-qa` with an admin credit if needed.

Test results (this pass):

| Command | Result |
|---|---|
| `npm run test:commercial` | **57 tests, 17 suites, 57 pass, 0 fail, 0 cancelled, 0 skipped** (after correcting the stale ledger assertion) |
| `npm run test:press-center` | **96 tests, 23 suites, 96 pass, 0 fail** |
| `npm run test:press-dates` | **44 tests, 6 suites, 44 pass, 0 fail** |
| `tsc --noEmit` | No errors in files touched by the audit. About 53 pre-existing errors in unrelated files remain (earlier counts ranged from 53 to 89 lines). Not re-run in this pass. |

## 10. Preview deployment confirmation

- Command: `vercel --yes` (Preview only; no `--prod`).
- **deployId: `dpl_CQptV6w7mG76XGJZjAYF2M9dVn3t`** (READY, target null = Preview).
- URL: https://saferu-backend-mwk1zcws3-anthonys-projects-304858b5.vercel.app
- Alias: https://saferu-commercial-validation.vercel.app now points to that deployment (`vercel alias set` succeeded).
- Includes the B-1 fix and the corrected ledger test; all fixes remain uncommitted.
- hostHash `884539a08487`, envVar `POSTGRES_URL`, dbNameHash `693fe5919fc2` confirmed through the read-only GET. Not Production (`d9e5e04eb3dd`).
- Balances after deploy: `a@saferu.com` 31,668; `press-qa@saferu.com` 189,632.
- Superseded: `dpl_Bq9f9wXbuzehBsa9EHwaMjDfCrau`, `dpl_AzLphdnKwPB9SHyVkvQUnfYDyT5o`.
- **Update 2026-11-29:** the alias now points to **`dpl_9Cvsep3N6n98SjFsxn8WiYAPRb1a`** (https://saferu-backend-qqojj8095-anthonys-projects-304858b5.vercel.app, Preview, READY). It adds the text-fidelity policy (section 12) and the Preview-only `restore_monthly` QA action (section 13). hostHash `884539a08487` re-confirmed. `dpl_CQptV6w7mG76XGJZjAYF2M9dVn3t` is superseded. Still uncommitted. No Production changes.

## 11. Manual acceptance tests requiring the user

Use the Preview alias. Record the balance before and after each action. `a@saferu.com` has 31,668 tokens; `press-qa` has 189,632.

1. `/pio-tool/new`, rough notes (`pd-rough-notes`): non-empty draft; ledger delta equals the displayed tokens.
2. Limited shooting with no incident date: the body states no incident date (D-1).
3. Contradictory input: a draft with visible review notes, or an explicit block with **no** charge (B-2 currently shows no notes).
4. Arrest with a named arrestee: no guilt language, and no "anonymous" wording when the tip line is unspecified.
5. Generate-all with Facebook, X and talking points: every part appears; no duplicated warnings.
6. Force an error (offline or invalid input): no charge, clear message.
7. Revise / regenerate: one charge per successful generation.
8. **B-1 live check:** after a generation, confirm monthly `used` rises only by the settled amount and packs do not grow. Check the new `ai_settle` row shows `monthlyConsumed` > 0 and `packsConsumed` = 0 when monthly covers it (D-2). Run on a member with monthly allowance remaining.
9. Insufficient-token path: pack modal and checkout return.
10. Each other tool, one generation: event cancellation, translate (Spanish), customize, holiday, community request. Check quality and the ledger feature label.
11. Admin Members token usage panel matches section 8. Mobile pass of `/pio-tool/new`.
12. **Graphic Studio end to end** with the agency logo set: the logo sits bottom-right undistorted; the headline and message match the approved text character for character; about 8.4k charged (D-GS1).
13. Remove or corrupt the logo and generate: amber "logo could not be loaded" notice.
14. Force a QA failure: safe "not charged" message and unchanged balance.
15. Revise with a vague edit: if QA rejects it, the previous graphic remains and nothing is charged.
16. Save, open `/pio-tool/saved-graphics`, download, copy caption, remove. As a second member, Save with the first member's `graphicId` returns 404.
17. PDF export: open the print dialog and check no placeholder text, with agency settings both filled and empty.
18. **O-1:** sign in as member A, generate, sign out, sign in as member B on the same browser: confirm whether A's history is visible (expected today: yes).
19. Admin decision: whether to apply a goodwill refund on the two `a@saferu.com` charges (up to 18,332), and whether to clean up `press-qa` ledger/bucket history.

---

**Bottom line:** commercial testing paused; NOT launch-ready. Test counts: commercial 57/57, press-center 96/96, press-dates 44/44. No confirmed open Critical or High defects; the blockers are unverified live paths (B-1 settle, Graphic Studio generation and billing), uncommitted code, and the open O-1 history privacy issue.


## 12. Graphic Studio: text fidelity policy and live generate / revise (2026-11-29)

Preview only. Alias `saferu-commercial-validation.vercel.app`, **deployId `dpl_9Cvsep3N6n98SjFsxn8WiYAPRb1a`** (READY, target null), hostHash `884539a08487`. Member `press-qa@saferu.com`. `a@saferu.com` was not touched (not even read). Artifacts: `tmp-iso/press-audit/gs-live/`.

### 12.1 Text fidelity policy (code)

Before: the QA model self-reported text status, `compareExtractedText` was never called, and any non-pass outcome (including "uncertain") triggered up to 3 full regenerations and then blanked the paid graphic.

Now (`lib/graphic-studio/text-fidelity.ts`, `qa-normalize.ts`, `inspection-types.ts`, `graphic-billing.ts`, `generate.ts`, `revise-image.ts`, both routes, `safety-tip/page.tsx`):

| Case | Result |
|---|---|
| Bullets, list markers, line breaks, wrapping, case, curly quotes, `&` vs `and`, `don't` vs `do not`, hyphen/slash, trailing punctuation | **Never a defect.** Normalized away. A model "mismatch" or "uncertain" claim is overridden when its own read-back equals the approved copy. |
| Inflection only (`vehicle`/`vehicles`) or one dropped/added filler word in a message of 8+ words | **minor**: note only, ships. |
| 1-2 near-miss misspellings | **spelling**: one auto-revise, then delivered with a prominent warning, **charged**. |
| 3+ typos, or a few wrong/missing words | **moderate**: one auto-revise, then delivered with warning. Charged unless the QA model also confirms the mismatch. |
| Changed negation / number (phone, 911) / key action word (`never`, `leave`, `all`, `only`...), or more than 25% of words wrong, or text missing | **material**: one auto-revise, then delivered with a red review warning and **NOT charged** (reservation abandoned, same as the empty-output policy). |
| Reader could not confirm the text (uncertain, no read-back) | Delivered with a review warning, charged, **no regeneration** (regenerating cannot fix an unreadable read-back). |
| Logo defect, unsafe depiction, wrong agency, QA unavailable | **Unchanged.** Never treated as text-only; still fails and is not charged. |

- Auto-revise for text-only problems is capped at **1** (`TEXT_FIDELITY_MAX_AUTO_REVISIONS`); other defects keep the cap of 2. No further full regenerations for text-only problems.
- **Generate:** a not-billable delivery returns the image plus `reviewWarning` and `charged:false`, skips the (billable) auto caption, abandons the reservation, and is saved with `review_warning` in `research_json`. The UI shows a red alert and does not auto-run the caption.
- **Revise:** possible/unverified text is delivered with the warning and charged. A confirmed materially wrong revision is rejected exactly as before (not charged, current graphic unchanged), so the customer never swaps a good graphic for a bad one.
- The QA prompt now says bullets/line breaks are not mismatches and to transcribe letter for letter without autocorrecting.
- No pricing constants changed.

### 12.2 Unit tests

New: 14 `diffApprovedText` tests in `text-fidelity.test.ts` and 19 policy tests in `text-fidelity-policy.test.ts`. They cover whitespace-only diffs (bullets, dashes, numbering, check marks, CRLF, wrapped lines, smart quotes, ampersand, contractions, hyphenated phone) versus realistic mismatches (`Lock It or Leave It` -> `Lock It and Lose It`, dropped `Never`, added `not`, `555-0199` -> `555-0198`, `911` -> `91`, `Leav`, `valuabels`, a swapped word, clipped message, unrelated caption), plus billing (material = not billable; spelling / unverified = billable with warning) and guard rails (logo, unsafe depiction and QA-unavailable are never text-only).

| Command | Result |
|---|---|
| `npm run test:graphic-studio` | **87 pass, 0 fail** |
| `npm run test:commercial` | **65 pass, 0 fail** |
| `npm run test:press-center` | **153 pass, 0 fail** |
| `tsc --noEmit` | No errors in changed files other than pre-existing ones (`qa-normalize.ts` `critical_failure` comparison, `qa.ts` legacy wrapper, `sharp.ts`, `qa-contradiction.test.ts`; identical in the old deployed source). |

### 12.3 Live run (one generate, one revise)

Input: category Crime Prevention, audience Drivers, style Bold Public Safety. Headline `Lock It or Leave It`; message `Lock your vehicle doors and take your keys with you.` No agency logo supplied.

**Generate: PASS.** 30 s, HTTP 200, `qaPassed: true`, no warning, `charged: true`. Image: `tmp-iso/press-audit/gs-live/generate.png`.

| Check | Result |
|---|---|
| Spelling | PASS, no errors |
| Message fidelity | PASS, headline and message match character for character |
| Readability | PASS. Large white headline with a yellow "or", clear message line on dark sky, strong contrast. The supporting line is on the small side but legible. |
| Logo | N/A (none supplied). No invented badge or placeholder box. Logo placement remains **unverified live**. |
| Composition | PASS. Text top-left, vehicle lower-left, key fob and lock icon right, no clipping. Realistic car, locked-door message consistent with the copy. |
| Caption | Present, on-message, no invented facts. |

**Revise: PASS (with a composition note).** Request: *make the headline noticeably larger and bolder, supporting line slightly larger, keep everything else the same.* 26 s, HTTP 200, `inspectionOutcome: passed`. Image: `gs-live/revise.png`.

- Change applied: headline and supporting line clearly larger and bolder.
- Preservation: car, street, sky, key fob, lock icon, colors, and wording unchanged. Text still exact.
- **Note (minor FAIL on layout):** the enlarged headline and supporting line now run to the key-fob hand; the end of "you." and the headline's final "t" touch the thumb/ring area. Still readable, no text lost, but a human would nudge it. The QA gate correctly did not block this (composition taste is never critical).
- Finding: a raw full-resolution PNG (2.98 MB, about 3.97M base64 chars) is rejected by the revise route with **413** before any charge (verified: reserve then refund, balance unchanged). The real UI re-encodes to JPEG q0.92 first, so customers are not affected. The harness did the same.

### 12.4 Token ledger (press-qa, Preview)

| Step | Action | Ledger row | Delta | Balance after |
|---|---|---|---|---|
| Start | | | | monthly 0, packs 189,632, remaining 189,632 |
| Generate | `graphic_generate_image` | `ai_settle`, packs 10,000 | **-10,000** (8,000 image + 2,000 caption estimate) | 179,632 |
| Revise (413, oversized PNG) | `graphic_revise` | `ai_refund`, refunded | **0** | 179,632 |
| Revise (JPEG) | `graphic_revise` | `ai_settle`, packs 8,000 | **-8,000** | 171,632 |

- Generate and revise are separately identifiable: distinct `feature: graphic_studio` rows with actions `graphic_generate_image` and `graphic_revise`, distinct reservation ids.
- Charges match policy: generate = image estimate 8,000 + caption 2,000; revise = 8,000. **No charge on failure** (the 413 row is `ai_refund`, delta 0, balance unchanged).
- Total GS spend this pass: **18,000 tokens**. The caption was settled at its estimate, so exactly 10,000 shows up (no caption usage reported).
- The review-warning / no-charge branch was **not hit live** (the model rendered the text correctly). It is covered by unit tests only.

## 13. B-1 live validation (2026-11-29)

Same deployment (`dpl_9Cvsep3N6n98SjFsxn8WiYAPRb1a`, hostHash `884539a08487`). Full detail: `tmp-iso/press-audit/b1-live-validation.json`. **Verdict: PASS.**

**Fixture (disclosed).** press-qa had `monthlyRemaining` 0, so a monthly refund could not be observed. I restored **30,000 to the monthly bucket only** through a new Preview-only admin action (`POST /api/admin/preview-qa-member?confirm=1 {action:"restore_monthly"}`; Preview env, deploy-SHA header, hostHash `884539a08487`, `press-qa*@saferu.com` only, labeled ledger row `admin_qa_restore_monthly`). Packs were not touched. This route exists only on this Preview deployment and refuses Production.

| Step | monthlyRemaining | packs | remaining |
|---|---|---|---|
| Before fixture | 0 | 171,632 | 171,632 |
| After fixture (B-1 start) | 30,000 | 171,632 | 201,632 |
| After successful `generate-all` (Facebook only): reserved 20,000, settled 11,263 | **18,737** | **171,632** | 190,369 |
| After abandoned `generate-all` (invalid input, reservation 20,000 straddling monthly 18,737 + packs 1,263) | **18,737** | **171,632** | 190,369 |

- **Settle refund:** 30,000 - 11,263 = 18,737. Ledger row `ai_settle`: `monthlyConsumed` 11,263, `packsConsumed` 0. The unused 8,737 went back to **monthly**; **packs did not inflate**.
- **Abandon:** the reservation consumed both buckets (18,737 monthly + 1,263 packs). After release, monthly and packs are restored **exactly** (18,737 / 171,632). This is the case the old code would have refunded entirely to packs (packs 191,632, monthly 0). Ledger row is `ai_refund`, delta 0.
- Caveats: the failure leg is a validation abandon (no provider call) through the same `releaseReservation` path as provider failures; the settle refund fully fit in monthly (the straddle is proven by the abandon leg, not by a straddling settle). Translate cannot test this because it settles with null usage, which bills the full reserved 3,000.

**Cumulative press-qa balance:** monthly 18,737, packs 171,632, remaining 190,369 (used 81,263 of 100,000). Spend this pass: 18,000 (GS) + 11,263 (B-1) = 29,263 ledger-metered tokens, plus the 30,000 monthly fixture credit.

---

## Production read-only risk assessment (2026-11-28, ~22:00 ET)

**Method:** read-only. Vercel deployment metadata and the deployed source (GET only) were diffed against the working tree. Public pages and four admin/preview paths were checked with GET only. No deploys, env changes, POSTs, DB access or token use. Full detail: `tmp-iso/production-read-only-assessment.json`.

**Where Production is:** saferu.com is served by `dpl_5iEpoVm...`, built by CLI at 14:09 ET today from commit `c7fa0b6` plus a dirty working tree. It is not a git build. **Every Press Center fix made after 14:09 is NOT live.** That includes the token ledger and all 21:xx audit fixes. The site is up (HTTP 200 on all public pages checked).

**Verdict:** no CRITICAL live-customer risk found (no outage, data leak or unauthenticated hole). Several audit defects are live, and the billing ones are HIGH.

| # | Defect | Live now? | Severity |
|---|--------|-----------|----------|
| 1 | Blank press release when `mustReview` | Yes, route returns `ok:true` with an empty release | High |
| 2 | Settle charges empty output | Yes, no usable-output check before settle | High |
| B-1 | Refunds credit **packs**, not monthly | Yes. `atomicCreditTokens` always adds to packs. Every successful generation and every abandoned request moves the unused reserve into packs, and packs survive the monthly reset | High (revenue leak; members benefit; a member could farm it deliberately) |
| O-1 | Unscoped `pio_history` localStorage | Yes | Medium-High (privacy on shared PCs) |
| 5 | Community request 911-only / tip line | Partly. Tip-line restore exists; 911-only guard and fallback do not | Medium-High |
| 6 | Graphic Studio | Yes. Under-billing (~0.4k charged vs 8k), blind SSRF via client logo URL, no traversal guard on `/` logo paths, `graphicId` overwrite without an ownership check (needs another member's UUID) | High billing / Medium security |
| 7 | PDF XSS / placeholders | Yes. Unescaped `document.write`, same-origin | Medium |
| 8 | Holiday OpenAI 400 | Yes. `json_object` format without "JSON" in the prompt, so the feature fails; no charge | Medium |
| 9 | Preview-only routes | **No.** `preview-token-exhaust` and `preview-qa-member` are not in the Production build and return 404. Working-tree versions are guarded by `VERCEL_ENV`, SHA header, hostHash and a hard production refusal. `content-library-migrate` returns 401 | Low |
| 10 | Stripe / webhook / auth | Public key is `pk_live`. Webhook signature verification, email verification and rate limits are present. Secret key mode and webhook secret presence NOT verified (env listing declined) | Low / unverified |
| H-1 | Deploy hygiene | CLI deploy from a dirty tree (no rollback by commit). No `.vercelignore`: `.env*` and `data/*.json` (admin-users, member-sessions, free-members) were uploaded in the deployment source | Medium |

**Recommended now:**
- No rollback or customer restriction needed.
- Do NOT promote the dirty tree as-is. It carries a token-ledger DB migration and billing changes. Commit, sign off on Preview, then deploy from git.
- Run a read-only Neon query for `packs > 0` against Stripe pack purchases to size B-1.
- Add `.vercelignore`.
- Remove `SAFERU_CONTENT_CUTOVER_SECRET` from Production after cutover.
- Optionally hide the holiday-content button.

**Unknown:** real customer counts for B-1, blank-output charges and affected members (no DB access); Production env contents.


---

## 14. Final release-candidate verification (2026-11-29, Phase 2 and 3)

Preview only. No Production changes. No AI Post Generator. No goodwill refund. No parallel agents. Commercial testing remains paused.

### 14.1 Code-path verification (Phase 2)

| Item | Result | Evidence |
|---|---|---|
| **O-1** member-scoped history | **Complete.** `lib/member-storage-scope.ts` keys every client store by member id (`pio_history:m:<id>`, plus events, templates, custom highlights, agency settings). No scope means reads return empty and writes are refused. Legacy unscoped keys are never read implicitly (explicit import or discard only). The scope is set from the server-verified session in `pio-tool-shell.tsx` and cleared on sign-out in `sidebar.tsx` and `header.tsx`. | `member-storage-scope.test.ts`, `pio-history-store.test.ts`; browser C5 below |
| **X-280** | **Complete.** `ensureXPostWithinLimit` (as-is, one rewrite retry, then deterministic shortening at a sentence or clause boundary, with a review note) is used by customize-message, event cancellation (closes O-2) and event generate (closes O-3). `multi-output-ai` and `event-posts-ai` use `fitXPost` as the final guard. Facebook, Nextdoor and Email are never clipped. | `x-post-limit.test.ts`, `event-posts-ai.quality.test.ts` |
| **Purchase confirmation** | **One real gap found and fixed.** The checkout-success page showed "AI tokens added" to any paid member for **any** `session_id`, including a fake one, because a failed or 404 session lookup was silently ignored. Now a pack session that is not owned by the signed-in member (404) or not authenticated (401) shows a clear error and never a confirmation. A transient lookup failure (5xx, network) still shows a soft confirmation. | `app/pio-tool/checkout-success/page.tsx` |
| **Confirmation visibility (C7 timeout)** | **Fixed.** The confirmation card is now a `role="status"` `aria-live="polite"` region containing the headline (tokens purchased), the detail (balance, "continue where you left off") and the Continue link is directly below it. The loading and warning states are also `role="status"`. `data-testid`s were added. It is never auto-dismissed or auto-redirected. The earlier C7 timeout was the harness waiting on a mock session that, by design, can no longer be "confirmed". | browser C7 below |

No other gaps were found. Pre-existing `tsc --noEmit` errors in unrelated files remain (`next.config.mjs` sets `ignoreBuildErrors`); none are in the files touched here.

### 14.2 Test suites (final, on the committed tree)

| Command | Result |
|---|---|
| `npm run test:commercial` | 65 tests, 65 pass, 0 fail |
| `npm run test:press-center` | 157 tests, 157 pass, 0 fail |
| `npm run test:press-dates` | 50 tests, 50 pass, 0 fail |
| `npm run test:graphic-studio` | 87 tests, 87 pass, 0 fail |
| `npm run test:commercial-journey` | ok (webhook idempotent, email verification gated, Stripe does not verify email) |
| `next build` in a clean checkout of `917e849` | Succeeds (proves the commit is self-contained; the unstaged site and content-migration work is not required) |

### 14.3 Git

| Commit | Content |
|---|---|
| **`917e849`** | "Harden Press Center for commercial launch: token ledger, scoped storage, X 280, purchase confirmation". 190 files: token ledger and billing, Stripe mode and webhook idempotency, email verification, Press Center AI libs and routes, Graphic Studio billing and text fidelity, O-1 scoped storage, X-280, checkout confirmation, `.vercelignore`, `.gitignore`, tests and eval harness. Four files outside the Press Center (`app/layout.tsx`, `middleware.ts`, `lib/seo*.ts`, `lib/content-redirects.ts` and their direct imports) are included because committed files import them. |
| docs commit | This report and `SAFERU_PRODUCTION_RELEASE_PLAN.md` (the SHA is in the hand-off message; docs only, no code). |

Left **unstaged on purpose** (not Press Center audit scope, or sensitive): site and SEO pages, Squarespace/content-library migration code and scripts, library graphics admin, weekly-campaign admin changes, older `SAFERU_*` docs, `scripts/qa`, all `data/*.json` runtime stores (token balances, ledger, analytics, graphic records), the two blind-review zips, both answer-key JSON files, `tmp-inspect.json`, `SAFERU_AI_COMPARISON.html`, and `tmp-iso/`. A secret scan (Stripe keys, webhook secrets, DB URLs, private keys, JWTs, blob tokens) over the committed files found nothing.

**Pre-existing hygiene finding (not introduced here):** `data/admin-users.json`, `data/free-members.json`, `data/member-sessions.json`, `data/feedback-survey-config.json` and `data/content-visibility.json` are **tracked in git** despite being listed in `.gitignore`. They contain admin password hashes and member data. They were left as they are (not deleted, not rewritten). See the release plan (pre-release item P-9).

### 14.4 Preview deployment (this pass)

- **Final deployId: `dpl_5tLTiYtcGD2R1Bnw8oEWNo8pEMWL`** (READY, target null = Preview). URL: https://saferu-backend-jio7ajfp4-anthonys-projects-304858b5.vercel.app
- Alias https://saferu-commercial-validation.vercel.app points to it.
- **Code SHA: `917e849`** (clean clone of the commit, so the deployment is reproducible from git; no dirty tree). `VERCEL_GIT_COMMIT_SHA` is set, which the QA admin helper requires.
- hostHash `884539a08487` (Preview-isolated Neon; not Production `d9e5e04eb3dd`).
- **Disclosure: this took four Preview deploys, not one.** The first three were built from a git *worktree* and a local-path clone. The Vercel CLI did not attach git metadata to them, so `VERCEL_GIT_COMMIT_SHA` was empty at runtime and the Preview QA helper (which authorizes on that SHA) returned 401, which blocked the C6 debit and restore test. Superseded and unused: `dpl_Fgqgd5GsfykANwSgbdvmudWpXGDU`, `dpl_BKjVoMLrJm8CPVhkYbRPe1SwVrD3`, `dpl_4Hds9FinafnuzVejXFt182Vp6Mms`. All Preview, all identical code. Cause for the future: deploy from a clone whose `origin` is the real GitHub URL.
- `.vercelignore` is active for this deploy (uploaded about 2.6 MB; env files, local data stores and audit artifacts excluded). `data/admin-users.json` is intentionally still uploaded because admin sign-in reads it at runtime.

### 14.5 Browser finish results (Phase 3): flows C5-C9 and release smoke

Script `tmp-iso/_browser-cx-finish.mjs` (hardened: re-validates the session before every flow and re-signs-in, sign-out API fallback, long cold-start timeouts, no dependency on a@). Results `tmp-iso/press-audit/_browser-cx-finish.json` (+ `_browser-cx-finish-C6.json` for the C6 re-run), screenshots in `tmp-iso/press-audit/browser-shots/finish/`.

| Flow | Result | Notes |
|---|---|---|
| S0 alias identity, DB isolation, a@ baseline | **PASS** | hostHash `884539a08487`, not Production. a@ baseline 31,668 |
| S1 sign in press-qa + one real press-release generation (release smoke) | **PASS** | HTTP 200, 906-char release, no placeholders, 7,830 tokens spent, history saved under `pio_history:m:4e250e…`, no legacy `pio_history` key |
| **C5** history isolation | **PASS** (fallback proof) | press-qa signed out: scoped key stays, no unscoped key, signed-out visitor sees 0 rows and not the title; switching back shows the history intact. **a@ sign-in failed 3 of 3 (`/api/members/login` 401 = credentials rejected; the stored temporary password for a@ is stale).** This is a harness credential problem, not a product defect, so the second-member leg used the allowed fallback (keys + signed-out empty). The earlier run, where a@ saw 0 rows on a real a@ session, remains the direct proof. |
| **C6** insufficient-token modal | **PASS** | Debit press-qa to 0 on Preview, real generate attempt rejected **403 `OUT_OF_TOKENS`** (the documented contract; the old harness wrongly expected 402), "Out of AI Tokens" modal, exactly 3 packs ($10 / $20 / $50), carry-over and next-reset copy, Billing link, dismiss works, nothing charged, mobile modal fits 390 px. **Restored immediately: 158,920 before, 158,920 after.** The first run's only two failed checks were the 402-vs-403 assertion. Re-run alone with the corrected assertion: all checks pass. Window about 20 s. |
| **C7** purchase confirmation | **PASS** (17/17) | (a) a **fake** session is *not* confirmed: clear "could not match" message with a way back; (b) with the purchase lookup network-mocked as an owned 25,000-token pack (no real purchase exists), the page shows a visible `role=status` / `aria-live` panel: "25,000 AI tokens added", "Your purchase went through", the real current balance, "You can continue where you left off", a **Continue to your tool** link to the original tool, not auto-dismissed after 3 s, no overflow; clicking Continue returns to `/pio-tool/new`; (c) cancelled variant: "No charge was made"; (d) missing session id message; (e) a signed-out visitor never sees a confirmation. **Not covered:** a real Stripe-paid session end to end (see 14.7). |
| **C8** mobile 390x844 | **PASS** (13/13) | settings, voice memory, templates, help, history, checkout-success: render, no horizontal overflow; Continue button inside the viewport |
| **C9** final balances | **PASS** | press-qa net spend 7,830 (the single smoke generation); a@ unchanged; hostHash unchanged |

Console noise only: Vercel Live script blocked by CSP (Preview toolbar, B-3), expected 401/403/404 from the negative tests.

### 14.6 Balances at the end of this pass

| Member | Remaining | Notes |
|---|---|---|
| **a@saferu.com** | **31,668** (monthly 0, packs 31,668) | **Unchanged.** Never generated, debited or credited. Only a sign-in was attempted (rejected) and read-only GETs |
| press-qa@saferu.com | 158,920 | 166,750 at start of this pass, minus the 7,830-token smoke generation; the C6 debit of 158,920 was fully restored (twice, both runs) |

hostHash `884539a08487` on every call.

### 14.7 What is still unverified (honest list)

1. **A real Stripe-paid token-pack checkout through the return page and webhook on this RC.** Webhook idempotency, mode and eligibility are unit-tested; an earlier Preview build credited a@ via `pack_purchase`. On `1a4a7d9` / current Preview: a test-mode `$20` Checkout Session (`generations-12`) was created with correct metadata, but payment was not completed (no test-card attach via MCP). Still open — see section 18.5.
2. A second real member in the same browser (C5 direct proof) in this build: a@'s stored test password is stale.
3. Logo placement on a generated graphic (no agency logo supplied) and the review-warning / no-charge graphic branch (no natural failure).
4. B-2 (contradictory facts give zero review notes), G-2 (agency settings and billing UI only smoke-tested), and Spanish translate / event cancellation / PDF through the browser: covered by unit tests and lib-level real AI only.
5. The Production database: backup, existing token-pack inflation (B-1) and counts of blank-output charges are unknown without read-only DB access.

## 15. Updated defect status (supersedes section 7 where different)

| ID | Status |
|---|---|
| O-1 history in shared localStorage | **Fixed** in `917e849`; browser-verified (keys, signed-out empty, switch back) |
| O-2 X cancellation over 280 hard-fails | **Fixed** (`ensureXPostWithinLimit` + `finalizeCancellationDraft`) |
| O-3 event customize X cut mid-sentence | **Fixed** (same helper) |
| U-3 fixes uncommitted | **Fixed**: committed `917e849` and deployed from a clean clone |
| Checkout-success false confirmation for a non-owned or fake `session_id` | **New, found and fixed** in this pass |
| B-2, D-GS7 (residual), GS-1, GS-2, GS-3, cost exposure, G-2 | Open, Medium/Low, none block launch; see section 7 |
| `data/admin-users.json` etc. tracked in git | Open, Medium (hygiene); release plan P-9 |
| Stale a@ test password | Test-harness only |

No confirmed open Critical or High defect in the audited scope.

## 16. Production High-risk table

Source: read-only Production assessment (`tmp-iso/production-read-only-assessment.json`). **Nothing in Production was modified.** Production runs `dpl_5iEpoVm...` built from `c7fa0b6` plus an uncommitted tree at 14:09 ET on 2026-11-28; none of the audit fixes are live there. The site is up (200 on every public page checked). **Registering and buying are both still possible on Production today** for every row below, because none of these issues breaks sign-up or Stripe checkout; they affect what happens *after* a member is signed in and paid.

| # | Issue (live in Production now) | Customers / workflows affected | Register / purchase still possible? | Data / billing risk | Mitigation available now (no deploy)? | Fixed in RC `917e849`? |
|---|---|---|---|---|---|---|
| 1 | Blank press release returned as success when the QA gate withholds output | Paying members generating press releases; frequency unknown | Yes / Yes | Customer sees an empty release | None safe without code; support can regenerate | **Yes** (usable-output guard, abandon) |
| 2 | Settle charges blank or unusable output | Members of press release, community request, holiday | Yes / Yes | **Billing:** members charged about 7k tokens for nothing | Manual admin credit per support ticket (user decision) | **Yes** |
| B-1 | Refunds credit **packs**, not monthly: packs inflate; a member can repeat a cheap invalid request to convert monthly allowance into permanent packs | Every active member; exploitable by any paid or trial member | Yes / Yes | **Revenue leak** and wrong pack accounting; members benefit, SaferU pays OpenAI cost | Read-only Neon query (packs > 0 vs Stripe pack purchases) to size it; watch the ledger. A code hotfix is the only real fix | **Yes** (verified live on Preview, section 13). **Existing inflated packs are NOT repaired by the deploy**; needs the sizing query and an owner decision |
| O-1 | Unscoped `pio_history` localStorage | Members on **shared agency computers**; law-enforcement narratives | Yes / Yes | **Privacy**: next user sees previous user's drafts | Tell shared-PC agencies to use separate browser profiles and clear site data | **Yes** (browser-verified; old unscoped data is never shown, offered as explicit import/discard) |
| 5 | Community request can be 911-only or tip-line-only and is charged | Community / video request users | Yes / Yes | Billing for a useless draft | None | **Yes** (reconcile + usable guard, live re-verified) |
| 6 | Graphic Studio: under-billing (about 0.4k charged vs 8k), blind SSRF via a client logo URL, `/` logo path traversal, graphic overwrite by id | Graphic Studio users; needs a verified paid member to exploit | Yes / Yes | **Billing leak** on every graphic; low-exploitability security | Optionally disable Graphic Studio navigation; no safe config toggle exists | **Yes** (10,000 tokens per graphic, 8,000 per revise, verified live; path containment; Blob-host allowlist; ownership check) |
| 7 | PDF export injects unescaped HTML via `document.write`, prints placeholders | Anyone exporting PDF | Yes / Yes | Self-XSS in the user's own session; cross-account via O-1 on shared PCs | None | **Yes** (escape, safe image URL, empty fields omitted; unit-tested) |
| 8 | Holiday content always fails (OpenAI 400) | Ideas page holiday button only | Yes / Yes | No charge; reservation refunded (to packs, see B-1) | Hide the holiday button | **Yes** (prompt states JSON) |
| 9 | Preview-only admin routes | None | Yes / Yes | **Not live**: they return 404 in Production; the RC versions refuse Production | n/a | Guarded in RC |
| 10 | Stripe live key, webhook secret and email provider config | All purchases | Yes / Yes | **Unverified**: only `pk_live` prefix seen; secret key mode and webhook signing secret not confirmed | Owner checks the Vercel dashboard | RC adds a Stripe-mode guard and idempotency (`stripe-mode.ts`, `stripe-webhook-idempotency.ts`) |
| H-1 | Deployed from a dirty tree, **no `.vercelignore`**: `.env*`, `data/admin-users.json`, `member-sessions.json`, `free-members.json` etc. were in the uploaded source | Source visible to Vercel team members | Yes / Yes | **Credential hygiene**; rollback by commit impossible | Rotate any real secret that was in those files | **Partly**: `.vercelignore` added and RC is deployed from a commit; tracked `data/*.json` still in git (P-9) |

**Net:** no Critical live-customer risk found. The billing items (2, B-1, 6) are the reason to get the RC to Production, in the planned window, after a database backup. **Do not promote the dirty working tree.** Deploy only the commit.

## 17. Final launch verdict

> *Superseded by section 18.7.*

**CONDITIONAL GO for the release candidate; NOT launched; commercial testing stays paused.**

- **Press Center RC `917e849`:** code is committed, builds from a clean checkout, passes all 359 automated tests across the four suites, is verified on an isolated Preview (real AI generation, O-1, insufficient-token modal with restore, purchase-confirmation UI, mobile), and has no open Critical or High defect in scope.
- **What must happen before Production** (full detail in `SAFERU_PRODUCTION_RELEASE_PLAN.md`): Neon backup and point-in-time marker, Production env verification (Stripe live secret and webhook secret, `RESEND_FROM`, `APP_URL`), the read-only B-1 sizing query, a decision on existing inflated packs and on goodwill credits (neither done here), a low-traffic deploy window, and the post-deploy checks.
- **What is not proven:** a real paid Stripe pack purchase on this exact build (14.7). Run one test-mode purchase on Preview, or accept this risk for the first Production hour and watch the first pack purchase.
- **Why not "unconditional GO":** the Production database is unaudited, the Stripe live configuration is unverified, and the pack-purchase path has only mocked UI coverage in this build.

## 18. Login-lockout RC (`1a4a7d9`) — Preview validation

Date: 2026-11-29 evening (ET). Scope: Preview only. **No Production deploy.**

### 18.1 Code and deploy

| Item | Value |
|---|---|
| RC commit | `1a4a7d957bacb087aa843cc58c5a426848df29bd` on `staging/ai-lean-v2` (lockout + release-plan revise; parent docs `47f4456`; Press Center harden `917e849`) |
| Preview deploy | `dpl_DixJ5Yks9AqaJtqpJRJ3yHqNTMQN` → alias `saferu-commercial-validation.vercel.app` |
| Branch vs origin | local `staging/ai-lean-v2` was **ahead of origin by 6 commits** at validation time — push before any Production window |
| Automated lockout | `npm run test:login-security` → **21/21 pass** (memory store + route wiring; Neon suite skipped locally because Preview secrets do not pull into `.env`) |

### 18.2 Login lockout — live Preview

Throwaway unknown emails only (never `a@saferu.com`, never admin).

| Check | Result |
|---|---|
| Failures 1–2 | `401` with `2` then `1` attempts remaining; identical message shape for unknown email |
| Failure 3 | `429`, exact lockout copy, `Retry-After: 900` |
| Attempt while locked | `429`, lock **not** extended |
| Signup (press-qa*) | `201` |
| Forgot-password while account key is locked | `200` / ok (reset path not gated by lockout) |
| Server errors | none (`5xx` would mean fail-closed DB write failure) |

Conclusion: durable Neon lockout is live on the commercial-validation Preview (in-memory fallback would not survive multi-instance Preview; fail-closed would have returned `500`).

### 18.3 Stripe test-mode (SaferU Commercial Testing sandbox `acct_1UfQvUJ8tbI1erre`)

| Check | Result |
|---|---|
| Webhook endpoint | Enabled for Preview URL; events include `checkout.session.completed` and (updated this session) `checkout.session.async_payment_succeeded`, plus subscription/invoice events |
| Customer portal configs | **Empty list** in this sandbox — "Manage billing" would fail here until a default portal configuration is saved |
| Live / Production Stripe | **Not linked in MCP** — P-5 remains owner-only (Dashboard live mode) |
| Pack Checkout Session | Created `cs_test_a0FoDwoicC098nZJ3T2a1ysskEitcVU1Zc6l6USuBrvl929ytSgIyebgA0` — `$20`, `productId=generations-12`, `memberEmail=press-qa-pack-…@saferu.com`, `payment_status=unpaid` |
| Paid pack on this RC | **Not completed** — no `checkout.session.completed` for any `generations-*` pack in this sandbox; only a prior paid subscription session exists |

### 18.4 Neon backup / B-1 Production query

Documented in `SAFERU_PRODUCTION_RELEASE_PLAN.md` sections 2A and 3A. **Not executed** (owner window; Production Neon credentials not used). No silent balance edits.

### 18.5 Pack purchase — status

**Preview ledger evidence (hostHash `884539a08487`, `press-qa@saferu.com`):** a `pack_purchase` row (`+50,000`, action `token_pack_purchase`) exists, followed by `ai_settle` translate (`-3,000`) drawn from packs. That proves the credit + consume path on the isolated DB for this Preview.

**Stripe sandbox Checkout list:** no *paid* `generations-*` Checkout Session is present (only an unpaid `$20` session created this evening, plus an older paid *subscription*). So agent tools could not re-prove a full Dashboard-visible card payment end-to-end in this pass; treat a one-click pay of session `cs_test_a0FoDwoicC098nZJ3T2a1ysskEitcVU1Zc6l6USuBrvl929ytSgIyebgA0` (test card `4242`) as optional confirmation, or accept the ledger evidence above and watch the first live pack in Production hour one.

### 18.6 High Production defects vs RC

Unchanged from section 16: High billing/privacy defects (#1 blank PR, B-1 monthly→packs, O-1 unscoped history, GS underbill, etc.) remain **fixed in RC code** and were previously verified on Preview for `917e849`. Production (`dpl_5iEpoVmn…`) still runs the dirty pre-RC tree.

### 18.7 GO / NO-GO

| Decision | Verdict |
|---|---|
| **Release candidate** | **CONDITIONAL GO** — lockout shipped and Preview-proven; Press Center High defects closed in RC |
| **Production deploy** | **NO-GO** until owner completes 18.8 |
| Commercial testing | Remains **paused** |

### 18.8 Manual actions before Production (owner)

1. Push `1a4a7d9` (+ this docs commit) to GitHub; redeploy Preview from the **named branch** (not detached HEAD) and confirm hostHash `884539a08487` (release plan step 5b).
2. Neon Production backup + verification (release plan §2A); tick P-1/P-2.
3. Read-only B-1 packs sizing on Production Neon vs Stripe live pack payments (P-3); decide goodwill vs labeled adjustments — **deploy does not rewrite balances**.
4. Stripe **live** Dashboard: webhook URL/signing secret match Production env; `sk_live_` / `pk_live_`; default Customer portal configuration saved (P-5). MCP only sees the test sandbox.
5. Complete one Stripe **test-mode** pack payment on Preview (18.5) or accept watching the first live pack in Production hour one.
6. Explicit owner approval before any `vercel --prod`.
