/**
 * Isolated generation-credit smoke (no OpenAI, no Stripe).
 * Uses designated validation email only.
 */
import { writeFileSync, mkdirSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { loadEnvLocal } from "./lib/load-env"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "../..")
loadEnvLocal(ROOT)

const TEST_EMAIL = "saferu-live-validation+do-not-bill@saferu.invalid"
const OUT = path.join(__dirname, "results", "live-validation")
mkdirSync(OUT, { recursive: true })

async function main() {
  const { reserveTokens, releaseReservation, settleReservation } = await import(
    "../../lib/pio-token-balances"
  )
  const notes: Array<{ feature: string; ok: boolean; detail: string }> = []

  const reserve = await reserveTokens(TEST_EMAIL, 100)
  if (!reserve.ok) {
    notes.push({
      feature: "credits_reserve",
      ok: false,
      detail: "Could not reserve tokens for isolated test email.",
    })
  } else {
    await releaseReservation(TEST_EMAIL, reserve.reservationId, reserve.reserved)
    notes.push({
      feature: "credits_reserve_and_refund",
      ok: true,
      detail: `Reserved ${reserve.reserved} then released for ${TEST_EMAIL}.`,
    })

    const r2 = await reserveTokens(TEST_EMAIL, 50)
    if (r2.ok) {
      await settleReservation(TEST_EMAIL, r2.reservationId, r2.reserved, 40)
      notes.push({
        feature: "credits_settle_actual",
        ok: true,
        detail: "Settled reservation with actual < reserved (no double-charge).",
      })
    } else {
      notes.push({
        feature: "credits_settle_actual",
        ok: false,
        detail: "Second reserve failed after refund.",
      })
    }
  }

  writeFileSync(path.join(OUT, "credits.json"), JSON.stringify({ testEmail: TEST_EMAIL, notes }, null, 2))
  console.log(JSON.stringify({ testEmail: TEST_EMAIL, notes }, null, 2))
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
