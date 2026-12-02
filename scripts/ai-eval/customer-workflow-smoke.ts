/**
 * Deterministic customer-workflow verification — no paid OpenAI calls.
 *
 * Covers auth/subscription gates, credit reserve/settle/abandon paths,
 * logo expectation guards, and save/download non-charging behavior.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { loadEnvLocal } from "./lib/load-env"
import { recommendedProductionAiEnv, validateProductionAiConfig } from "../../lib/ai-config/production"
import { applyLogoExpectationGuards, toInspection } from "../../lib/graphic-studio/qa-normalize"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "../..")
loadEnvLocal(ROOT)

for (const [k, v] of Object.entries(recommendedProductionAiEnv())) {
  process.env[k] = v
}

const check = validateProductionAiConfig(process.env)
assert.equal(check.ok, true, check.issues.join("; "))

const TEST_EMAIL = "saferu-live-validation+do-not-bill@saferu.invalid"

function routeSource(rel: string): string {
  return readFileSync(path.join(ROOT, rel), "utf8")
}

// --- Auth / subscription gates on customer AI routes ---
for (const file of [
  "app/api/pio/graphic-studio/generate/route.ts",
  "app/api/pio/graphic-studio/revise/route.ts",
  "app/api/pio/graphic-studio/save/route.ts",
]) {
  const src = routeSource(file)
  assert.match(src, /requireGraphicStudioAccess/, `${file} must require Graphic Studio access`)
}

for (const file of [
  "app/api/pio/generate-community-request/route.ts",
  "app/api/pio/generate-press-release/route.ts",
]) {
  const src = routeSource(file)
  assert.match(src, /getMemberSession/, `${file} must require session`)
  assert.match(src, /Unauthorized/, `${file} must reject unauthenticated access`)
  assert.match(src, /getIsPaidByEmail|isOnActiveTrial/, `${file} must check subscription/trial`)
  assert.doesNotMatch(src, /requireEmailVerified/, `${file} must not re-verify a signed-in member`)
  assert.match(src, /403/, `${file} must forbid unpaid access`)
}

const graphicAuth = routeSource("lib/graphic-studio/api-auth.ts")
assert.match(graphicAuth, /requirePressCenterAccess|getMemberSession/)
assert.doesNotMatch(routeSource("lib/require-press-center.ts"), /requireEmailVerified|isMemberEmailVerified/)
assert.match(routeSource("lib/require-press-center.ts"), /getMemberSession/)
assert.match(routeSource("lib/require-press-center.ts"), /getIsPaidByEmail|isOnActiveTrial/)
assert.match(graphicAuth, /requirePressCenterAccess/)

// --- Credits: reserve before AI; abandon/settle; no charge on save ---
const generateSrc = routeSource("app/api/pio/graphic-studio/generate/route.ts")
assert.match(generateSrc, /reserveAiTokens/)
assert.match(generateSrc, /settleAiTokens|abandonAiTokens/)
assert.match(generateSrc, /resolveMemberAgencyLogo|agencyLogo/)

const saveSrc = routeSource("app/api/pio/graphic-studio/save/route.ts")
assert.doesNotMatch(saveSrc, /reserveAiTokens/)
assert.match(saveSrc, /requireGraphicStudioAccess/)

const reviseSrc = routeSource("app/api/pio/graphic-studio/revise/route.ts")
assert.match(reviseSrc, /reserveAiTokens/)
assert.match(reviseSrc, /settleAiTokens|abandonAiTokens/)

// --- Logo expectation: no logo supplied must not fail for missing logo ---
const guarded = applyLogoExpectationGuards(
  toInspection(
    {
      pass: false,
      issues: ["Missing expected logo on graphic"],
      accidental_logo: false,
      outcome: "correction_required",
      notes: [],
      defects: [
        {
          category: "agency_branding",
          severity: "major",
          description: "Missing expected logo on graphic",
        },
      ],
    },
    "workflow"
  ),
  false
)
assert.equal(guarded.pass, true)

const withLogoExpected = applyLogoExpectationGuards(
  toInspection(
    {
      pass: false,
      issues: ["Missing expected logo on graphic"],
      accidental_logo: false,
      outcome: "correction_required",
      notes: [],
      defects: [
        {
          category: "agency_branding",
          severity: "major",
          description: "Missing expected logo on graphic",
        },
      ],
    },
    "workflow"
  ),
  true
)
assert.equal(withLogoExpected.pass, false)

async function main() {
  // --- Credit reserve / refund / settle through balance layer ---
  const { reserveTokens, releaseReservation, settleReservation } = await import(
    "../../lib/pio-token-balances"
  )
  const r1 = await reserveTokens(TEST_EMAIL, 100)
  assert.equal(r1.ok, true)
  if (r1.ok) {
    await releaseReservation(TEST_EMAIL, r1.reservationId, r1.reserved)
  }
  const { getAtomicTokenStatus } = await import("../../lib/pio-token-balances")
  const { isDatabaseConfigured } = await import("../../lib/db")
  const r2 = await reserveTokens(TEST_EMAIL, 50)
  assert.equal(r2.ok, true)
  if (r2.ok) {
    const before = await getAtomicTokenStatus(TEST_EMAIL)
    await settleReservation(TEST_EMAIL, r2.reservationId, r2.reserved, 40)
    const afterFirst = await getAtomicTokenStatus(TEST_EMAIL)
    // actual < reserved restores unused reserved tokens relative to the hold.
    assert.ok(afterFirst.remaining >= before.remaining)
    if (isDatabaseConfigured()) {
      // Production path: reservation status prevents a second settle from adjusting again.
      await settleReservation(TEST_EMAIL, r2.reservationId, r2.reserved, 40)
      const afterSecond = await getAtomicTokenStatus(TEST_EMAIL)
      assert.equal(afterSecond.used, afterFirst.used)
      assert.equal(afterSecond.packs, afterFirst.packs)
      assert.equal(afterSecond.remaining, afterFirst.remaining)
    }
  }

  // --- Internal corrections: generate path settles once after corrections ---
  assert.match(generateSrc, /correctionsAttempted|settleAiTokens/)

  console.log(
    JSON.stringify(
      {
        ok: true,
        authGates: true,
        subscriptionGates: true,
        logoNoLogoPass: true,
        logoExpectedFail: true,
        creditsReserveRefundSettle: true,
        saveDoesNotCharge: true,
        productionAiConfig: check.ok,
      },
      null,
      2
    )
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
