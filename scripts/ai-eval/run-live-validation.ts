/**
 * Final live validation — max $5 USD (conservative estimates).
 * Uses library paths directly (no Stripe). No production deploy.
 *
 *   npx --yes tsx --require ./scripts/ai-eval/shim-server-only.cjs scripts/ai-eval/run-live-validation.ts
 */

import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs"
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
import { CONSERVATIVE_USD, measureChatCostUsd, measureImageCostUsd } from "./lib/pricing"
import { recommendedProductionAiEnv } from "../../lib/ai-config/production"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "../..")
loadEnvLocal(ROOT)

const OUT = path.join(__dirname, "results", "live-validation")
const BUDGET_PATH = path.join(OUT, "budget.json")
const MAX_USD = 5
const TEST_EMAIL = "saferu-live-validation+do-not-bill@saferu.invalid"

type Note = { feature: string; ok: boolean; detail: string; estimatedUsd?: number; measuredUsd?: number }

function ensureOut() {
  mkdirSync(path.join(OUT, "graphics"), { recursive: true })
  mkdirSync(path.join(OUT, "writing"), { recursive: true })
}

function applyStagingConfig() {
  for (const [k, v] of Object.entries(recommendedProductionAiEnv())) {
    process.env[k] = v
  }
}

function writeJson(file: string, data: unknown) {
  writeFileSync(file, JSON.stringify(data, null, 2))
}

function afford(est: number, label: string): boolean {
  const b = loadBudget(BUDGET_PATH, MAX_USD)
  if (!canAffordPersistent(b, est)) {
    console.warn(`[live] SKIP ${label} — remaining $${remainingConservative(b).toFixed(2)} < $${est}`)
    return false
  }
  return true
}

function spend(id: string, est: number, measured?: number, note?: string) {
  const b = loadBudget(BUDGET_PATH, MAX_USD)
  recordSpend(b, id, est, measured, note)
  saveBudget(BUDGET_PATH, b)
}

async function verifyCredits(notes: Note[]) {
  const { reserveTokens, releaseReservation, settleReservation } = await import(
    "../../lib/pio-token-balances"
  )
  const reserve = await reserveTokens(TEST_EMAIL, 100)
  if (!reserve.ok) {
    notes.push({
      feature: "credits_reserve",
      ok: false,
      detail: "Could not reserve tokens for isolated test email (may already be exhausted).",
    })
    return
  }
  await releaseReservation(TEST_EMAIL, reserve.reservationId, reserve.reserved)
  notes.push({
    feature: "credits_reserve_and_refund",
    ok: true,
    detail: `Reserved ${reserve.reserved} then released for ${TEST_EMAIL} (no Stripe).`,
  })

  const r2 = await reserveTokens(TEST_EMAIL, 50)
  if (r2.ok) {
    await settleReservation(TEST_EMAIL, r2.reservationId, r2.reserved, 40)
    notes.push({
      feature: "credits_settle_actual",
      ok: true,
      detail: "Settled reservation with actual < reserved (no double-charge path).",
    })
  }
}

async function main() {
  ensureOut()
  applyStagingConfig()
  if (!existsSync(BUDGET_PATH)) {
    saveBudget(BUDGET_PATH, { maxUsd: MAX_USD, spentEstimatedUsd: 0, spentMeasuredUsd: 0, entries: [] })
  }

  if (!process.env.OPENAI_API_KEY?.trim()) throw new Error("OPENAI_API_KEY missing")

  const notes: Note[] = []
  const evaluation: Array<{ artifact: string; scores: Record<string, string>; ready: boolean; notes: string }> =
    []

  console.log(`[live] Config: lean=${process.env.SAFERU_AI_PROMPT_MODE} variant=${process.env.SAFERU_AI_IMAGE_VARIANT}`)
  console.log(`[live] Budget remaining: $${remainingConservative(loadBudget(BUDGET_PATH, MAX_USD)).toFixed(2)}`)

  // --- Credits (no OpenAI) ---
  await verifyCredits(notes)

  // --- Graphic Studio research ---
  const { researchSafetyGraphic } = await import("../../lib/graphic-studio/research")
  const topic =
    "Holiday shopping scam prevention — government agencies will not demand payment by gift card; hang up on urgent payment threats"
  let headline = ""
  let message = ""
  let visualConcept = ""
  let importantVisualDetails: string[] = []

  if (afford(CONSERVATIVE_USD.researchCopy, "research")) {
    console.log("[live] Research…")
    const t0 = Date.now()
    const research = await researchSafetyGraphic({
      category: "Other / Custom",
      topic,
      audience: "General Community",
      style: "Modern",
    })
    const est = CONSERVATIVE_USD.researchCopy
    if (!research.ok) {
      notes.push({
        feature: "graphic_research",
        ok: false,
        detail: research.detail || research.reason,
        estimatedUsd: 0,
      })
      if (/no credits remaining|credit_balance_exhausted|insufficient_quota/i.test(
        String(research.detail || research.reason || "")
      )) {
        notes.push({
          feature: "openai_billing",
          ok: false,
          detail:
            "OpenAI organization has no prepaid API credits. Top up at platform.openai.com billing, then re-run live validation (≤$5).",
        })
      }
    } else {
      spend(`research:holiday`, est, undefined, `durationMs=${Date.now() - t0}`)
      headline = research.data.headline
      message = research.data.message
      visualConcept = research.data.visual_concept
      importantVisualDetails = research.data.important_visual_details || []
      writeJson(path.join(OUT, "writing", "research-holiday.json"), research.data)
      notes.push({
        feature: "graphic_research",
        ok: true,
        detail: `headline="${headline}"`,
        estimatedUsd: est,
      })
      evaluation.push({
        artifact: "research-holiday.json",
        scores: {
          factual: "pass-pending-human",
          clarity: "review",
          publicationReady: "copy_needs_approval",
        },
        ready: true,
        notes: "Research produced structured copy; customer approval required before publish.",
      })
    }
  }

  // --- Image generation (lean autonomy, no logo) ---
  let imageBuffer: Buffer | null = null
  let graphicResult: Awaited<ReturnType<typeof import("../../lib/graphic-studio/generate").generateSafetyGraphic>> | null =
    null
  // Reserve for generate + possible 1 correction + QA
  const imageBudget = CONSERVATIVE_USD.imageGenerateHigh * 2 + CONSERVATIVE_USD.qaMini * 2
  if (headline && message && visualConcept && afford(imageBudget, "graphic_generate")) {
    console.log("[live] Generate graphic…")
    const { generateSafetyGraphic } = await import("../../lib/graphic-studio/generate")
    const t0 = Date.now()
    graphicResult = await generateSafetyGraphic({
      approvedHeadline: headline,
      approvedMessage: message,
      visualConcept,
      importantVisualDetails,
      style: "Modern",
      agencyLogoUrl: null,
      topic,
      audience: "General Community",
    })
    spend(
      `image:holiday`,
      imageBudget,
      undefined,
      `durationMs=${Date.now() - t0}; ok=${graphicResult.ok}`
    )
    if (!graphicResult.ok) {
      notes.push({
        feature: "graphic_generate",
        ok: false,
        detail: graphicResult.detail || graphicResult.reason,
        estimatedUsd: imageBudget,
      })
    } else {
      const dataUrl = graphicResult.data.imageDataUrl
      const b64 = dataUrl.split(",")[1] || ""
      imageBuffer = Buffer.from(b64, "base64")
      writeFileSync(path.join(OUT, "graphics", "holiday-lean-autonomy.png"), imageBuffer)
      writeFileSync(
        path.join(OUT, "writing", "holiday-prompt.txt"),
        graphicResult.data.promptUsed || ""
      )
      writeJson(path.join(OUT, "writing", "holiday-qa.json"), {
        qaPassed: graphicResult.data.qaPassed,
        outcome: graphicResult.data.inspectionOutcome,
        issues: graphicResult.data.qaIssues,
        correctionsAttempted: graphicResult.data.correctionsAttempted || 0,
      })
      notes.push({
        feature: "graphic_generate",
        ok: true,
        detail: `qaPassed=${graphicResult.data.qaPassed} outcome=${graphicResult.data.inspectionOutcome} corrections=${graphicResult.data.correctionsAttempted || 0}`,
        estimatedUsd: imageBudget,
      })
      evaluation.push({
        artifact: "holiday-lean-autonomy.png",
        scores: {
          textFidelity: "check_visually",
          branding: "no_logo_expected",
          safety: "check_visually",
          typography: "check_visually",
          publicationReady: graphicResult.data.qaPassed ? "qa_passed" : "needs_review",
        },
        ready: Boolean(graphicResult.data.qaPassed),
        notes: "Lean autonomy, no agency logo supplied.",
      })
    }
  }

  // --- Caption ---
  if (headline && message && afford(CONSERVATIVE_USD.writingGeneric, "caption")) {
    console.log("[live] Caption…")
    const { generateSafetySocialCaption } = await import("../../lib/graphic-studio/social-caption")
    const cap = await generateSafetySocialCaption({
      topic,
      headline,
      message,
      agencyName: "SaferU Validation PD",
    })
    spend(`caption:holiday`, CONSERVATIVE_USD.writingGeneric)
    if (cap.ok) {
      writeFileSync(path.join(OUT, "writing", "holiday-caption.txt"), cap.data)
      notes.push({ feature: "social_caption", ok: true, detail: cap.data.slice(0, 120), estimatedUsd: CONSERVATIVE_USD.writingGeneric })
    } else {
      notes.push({ feature: "social_caption", ok: false, detail: cap.detail || cap.reason, estimatedUsd: CONSERVATIVE_USD.writingGeneric })
    }
  }

  // --- Revise (if image + budget) ---
  if (imageBuffer && afford(CONSERVATIVE_USD.imageGenerateHigh + CONSERVATIVE_USD.qaMini, "revise")) {
    console.log("[live] Revise graphic…")
    const { reviseSafetyGraphicBuffer } = await import("../../lib/graphic-studio/revise-image")
    const { bufferToDataUrl } = await import("../../lib/graphic-studio/logo-assets")
    const t0 = Date.now()
    const revised = await reviseSafetyGraphicBuffer({
      currentBuffer: imageBuffer,
      editRequest: "Increase contrast of the headline text for mobile readability. Keep exact approved wording.",
      approvedHeadline: headline,
      approvedMessage: message,
      logo: null,
      skipQa: false,
    })
    const est = CONSERVATIVE_USD.imageGenerateHigh + CONSERVATIVE_USD.qaMini
    spend(`revise:holiday`, est, undefined, `durationMs=${Date.now() - t0}`)
    if (revised.ok) {
      writeFileSync(path.join(OUT, "graphics", "holiday-revised.png"), revised.data.buffer)
      notes.push({ feature: "graphic_revise", ok: true, detail: "Revision succeeded", estimatedUsd: est })
    } else {
      notes.push({ feature: "graphic_revise", ok: false, detail: revised.detail || revised.reason, estimatedUsd: est })
    }
  }

  // --- Press Center multi-output ---
  const pressEst = CONSERVATIVE_USD.writingSaferuPackage * 2
  if (afford(pressEst, "press_package")) {
    console.log("[live] Press package…")
    try {
      const { generateMultiOutput } = await import("../../lib/multi-output-ai")
      const { normalizePressReleasePayload } = await import("../../lib/pio-normalized-facts")
      const today = new Date().toISOString().slice(0, 10)
      const t0 = Date.now()
      const payload = normalizePressReleasePayload({
        agencyName: "SaferU Validation Police Department",
        city: "Springfield",
        state: "IL",
        incidentType: "Burglary",
        incidentSummary:
          "On November 23, 2026, officers responded to a residential burglary in the 400 block of Oak Street. Unknown suspect(s) entered through an unlocked rear door and took electronics. No injuries. Investigation ongoing. Tip line 555-0100 (not anonymous).",
        incidentDate: "2026-11-23",
        releaseDate: today,
        location: "400 block of Oak Street",
        investigationOngoing: true,
        tipLine: "555-0100",
        tipLineIsAnonymous: false,
        contactName: "PIO Test",
        contactPhone: "555-0199",
        contactEmail: "pio@saferu-validation.example",
        requestFootage: false,
        persons: [],
        arrests: [],
      })
      const press = await generateMultiOutput(payload, {
        pressRelease: true,
        facebook: true,
        twitter: true,
        talkingPoints: true,
        videoRequest: false,
      })
      if (!press.ok) {
        notes.push({
          feature: "press_package",
          ok: false,
          detail: press.detail || press.reason,
          estimatedUsd: 0,
        })
      } else {
        spend(`press:package`, pressEst, undefined, `durationMs=${Date.now() - t0}; ok=${press.ok}`)
        const d = press.data
        const pressText = String(d.pressRelease || "")
        const talking = String(d.talkingPoints || "")
        writeFileSync(path.join(OUT, "writing", "press-release.txt"), pressText)
        writeFileSync(path.join(OUT, "writing", "facebook.txt"), String(d.facebook || ""))
        writeFileSync(path.join(OUT, "writing", "x-post.txt"), String(d.twitter || ""))
        writeFileSync(path.join(OUT, "writing", "talking-points.txt"), talking)
        writeJson(path.join(OUT, "writing", "press-meta.json"), {
          qualityStatus: d.qualityStatus,
          statusLabel: d.statusLabel,
          humanReviewReason: d.humanReviewReason,
          detailsToVerify: d.detailsToVerify,
        })
        const bundle = [pressText, String(d.facebook || ""), String(d.twitter || ""), talking].join(
          "\n"
        )
        const tipAnonLeak =
          /\banonymous\b/i.test(bundle) && !/\bnot anonymous\b/i.test(bundle)
        notes.push({
          feature: "press_package",
          ok: true,
          detail: `qualityStatus=${d.qualityStatus}; tip_anonymity_leak=${tipAnonLeak}`,
          estimatedUsd: pressEst,
        })
        evaluation.push({
          artifact: "press-release.txt + facebook/x/talking-points",
          scores: {
            factual: tipAnonLeak ? "fail_tip_anonymity" : "pass_pending_human",
            tone: "review",
            publicationReady: tipAnonLeak ? "blocked" : String(d.qualityStatus || "review"),
          },
          ready: !tipAnonLeak && d.qualityStatus !== "needs_human_review",
          notes: tipAnonLeak
            ? "DEFECT: output claimed anonymity for a non-anonymous tip line."
            : `qualityStatus=${d.qualityStatus}`,
        })
      }
    } catch (err) {
      notes.push({
        feature: "press_package",
        ok: false,
        detail: err instanceof Error ? err.message : String(err),
        estimatedUsd: 0,
      })
    }
  }

  // --- Community request ---
  if (afford(CONSERVATIVE_USD.writingSaferuPackage, "community")) {
    console.log("[live] Community request…")
    const { generateCommunityRequestWithAI } = await import("../../lib/community-request-ai")
    const cr = await generateCommunityRequestWithAI({
      agencyName: "SaferU Validation Police Department",
      incidentType: "Burglary",
      location: "400 block of Oak Street",
      timeframe: "evening of November 23, 2026",
      whatToLookFor: "people or vehicles near unlocked rear doors",
      tipLine: "555-0100",
      tipLineIsAnonymous: false,
    })
    spend(`community`, CONSERVATIVE_USD.writingSaferuPackage)
    if (cr.ok) {
      writeFileSync(path.join(OUT, "writing", "community-request.txt"), cr.data)
      notes.push({ feature: "community_request", ok: true, detail: cr.data.slice(0, 140), estimatedUsd: CONSERVATIVE_USD.writingSaferuPackage })
    } else {
      notes.push({ feature: "community_request", ok: false, detail: cr.detail || cr.reason, estimatedUsd: CONSERVATIVE_USD.writingSaferuPackage })
    }
  }

  // --- Spanish ---
  const enSample =
    existsSync(path.join(OUT, "writing", "facebook.txt"))
      ? readFileSync(path.join(OUT, "writing", "facebook.txt"), "utf8")
      : "Officers are investigating a residential burglary. Call 555-0100 with information."
  if (enSample.trim() && afford(CONSERVATIVE_USD.writingGeneric, "spanish")) {
    console.log("[live] Spanish…")
    const { translateToAmericanSpanish } = await import("../../lib/pio-translate-ai")
    const es = await translateToAmericanSpanish(enSample, { contentType: "general" })
    spend(`spanish`, CONSERVATIVE_USD.writingGeneric)
    if (es.ok) {
      writeFileSync(path.join(OUT, "writing", "facebook-es.txt"), es.data)
      notes.push({ feature: "spanish", ok: true, detail: es.data.slice(0, 140), estimatedUsd: CONSERVATIVE_USD.writingGeneric })
    } else {
      notes.push({ feature: "spanish", ok: false, detail: es.detail || es.reason, estimatedUsd: CONSERVATIVE_USD.writingGeneric })
    }
  }

  // --- Event posts (if budget) ---
  const eventEst = CONSERVATIVE_USD.writingSaferuPackage * 2.5
  if (afford(eventEst, "events")) {
    console.log("[live] Event posts…")
    const { generateEventPostsWithAI } = await import("../../lib/event-posts-ai")
    const tomorrow = new Date(Date.now() + 86400000 * 5).toISOString().slice(0, 10)
    const today = new Date().toISOString().slice(0, 10)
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
    spend(`events`, eventEst, undefined, `ok=${ev.ok}`)
    if (ev.ok) {
      writeJson(path.join(OUT, "writing", "event-posts.json"), ev.data)
      notes.push({ feature: "event_posts", ok: true, detail: "Event campaign generated", estimatedUsd: eventEst })
    } else {
      notes.push({ feature: "event_posts", ok: false, detail: ev.detail || ev.reason, estimatedUsd: eventEst })
    }
  }

  // --- QA logo guard smoke (no API) ---
  const { applyLogoExpectationGuards, toInspection } = await import(
    "../../lib/graphic-studio/qa-normalize"
  )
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
      "local"
    ),
    false
  )
  notes.push({
    feature: "qa_no_logo_guard",
    ok: guarded.pass === true,
    detail: `pass=${guarded.pass} outcome=${guarded.outcome}`,
  })

  const budget = loadBudget(BUDGET_PATH, MAX_USD)
  const summary = {
    maxUsd: MAX_USD,
    spentEstimatedUsd: budget.spentEstimatedUsd,
    spentMeasuredUsd: budget.spentMeasuredUsd,
    remainingConservativeUsd: remainingConservative(budget),
    config: recommendedProductionAiEnv(),
    notes,
    evaluation,
    testEmail: TEST_EMAIL,
  }
  writeJson(path.join(OUT, "summary.json"), summary)
  console.log(JSON.stringify(summary, null, 2))
  console.log(`[live] Done. Estimated spent $${budget.spentEstimatedUsd.toFixed(2)} / $${MAX_USD}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
