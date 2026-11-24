import { writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { loadEnvLocal } from "./lib/load-env"
import {
  canAffordPersistent,
  loadBudget,
  recordSpend,
  remainingConservative,
  saveBudget,
} from "./lib/persistent-budget"
import { CONSERVATIVE_USD } from "./lib/pricing"
import { recommendedProductionAiEnv } from "../../lib/ai-config/production"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "../..")
loadEnvLocal(ROOT)
for (const [k, v] of Object.entries(recommendedProductionAiEnv())) {
  process.env[k] = v
}

const OUT = path.join(__dirname, "results", "live-validation")
const BUDGET_PATH = path.join(OUT, "budget.json")
const MAX = 5
const eventEst = CONSERVATIVE_USD.writingSaferuPackage * 2.5

async function main() {
  const b = loadBudget(BUDGET_PATH, MAX)
  if (!canAffordPersistent(b, eventEst)) {
    console.log(`SKIP budget remaining $${remainingConservative(b).toFixed(2)}`)
    return
  }
  const { generateEventPostsWithAI } = await import("../../lib/event-posts-ai")
  const tomorrow = new Date(Date.now() + 86400000 * 5).toISOString().slice(0, 10)
  const today = new Date().toISOString().slice(0, 10)
  console.log(`[retry] Event posts… remaining $${remainingConservative(b).toFixed(2)}`)
  const ev = await generateEventPostsWithAI({
    organizationName: "SaferU Validation Police Department",
    organizationType: "Police Department",
    eventName: "Community Coffee with a Cop",
    eventCategory: "Community Engagement",
    eventType: "Meet and Greet",
    eventDate: tomorrow,
    startTime: "10:00",
    endTime: "11:30",
    locationName: "Central Library",
    fullAddress: "100 Main St, Springfield, IL",
    eventDescription:
      "Informal meet-and-greet with officers. Free coffee. All ages welcome. Ask questions and connect with your local department.",
    eventHighlights: "Free coffee; meet officers; all ages welcome",
    contactEmail: "pio@saferu-validation.example",
    contactPhone: "555-0199",
    isRecurring: "no",
    agencyRole: "hosting",
    hostOrganization: "SaferU Validation Police Department",
    today,
    channel: "facebook",
    keys: ["announce"],
  })
  if (ev.ok) {
    recordSpend(b, "events:retry", eventEst, undefined, "ok=true")
    saveBudget(BUDGET_PATH, b)
    writeFileSync(path.join(OUT, "writing", "event-posts.json"), JSON.stringify(ev.data, null, 2))
    console.log(
      JSON.stringify(
        {
          ok: true,
          status: ev.data.status,
          posts: (ev.data.posts || []).length,
          remaining: remainingConservative(b),
        },
        null,
        2
      )
    )
  } else {
    // Do not charge full estimate for hard gate miss with no usable output
    recordSpend(b, "events:retry", Math.min(eventEst, 0.05), undefined, `ok=false; ${ev.detail || ev.reason}`)
    saveBudget(BUDGET_PATH, b)
    console.log(
      JSON.stringify(
        { ok: false, detail: ev.detail || ev.reason, remaining: remainingConservative(b) },
        null,
        2
      )
    )
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
