/**
 * Final controlled lean A/B benchmark — authorized max $5 USD.
 *
 *   npx --yes tsx scripts/ai-eval/run-final-benchmark.ts
 *
 * Uses frozen Phase 4 approved copy. Generates fresh creative strategies.
 * Persistent budget; skips duplicate experiment IDs on resume.
 */

import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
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
import { applyExperimentProfile } from "../../lib/ai-config/experiment-profiles"
import { phase3ConfigSnapshot } from "../../lib/ai-config/phase3"
import { graphicExperimentId } from "./lib/experiment-id"
import { filterEssentialSafetyConstraints } from "../../lib/graphic-studio/essential-safety-constraints"
import { validateCreativeStrategyForImage } from "../../lib/ai-intelligence/creative-strategy-guard"
import { conceptsMeaningfullyDiffer } from "../../lib/ai-intelligence/concept-differentiation"
import type { CreativeStrategy } from "../../lib/ai-intelligence/creative-strategy"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "../..")
loadEnvLocal(ROOT)

const OUT = path.join(__dirname, "results", "final")
const BUDGET_PATH = path.join(OUT, "budget.json")
const MAX_USD = 5
const TOPICS = ["holiday-scam", "child-passenger"] as const
const VARIANTS = ["lean_autonomy", "lean_creative_direction"] as const

type FrozenCopy = {
  topicId: string
  topic: string
  style: string
  audience: string
  challenge: string
  headline: string
  message: string
  messageFormat: string
  visualConcept: string
  importantVisualDetails: string[]
}

type GraphicCell = {
  topicId: string
  variant: (typeof VARIANTS)[number]
  experimentId: string
  blindId: string
  prompt: string
  visualDirection: string
  communicationObjective: string
  adaptiveRecommendation: { needed: boolean; reason: string } | null
  conceptsDifferFromAutonomy: boolean | null
  imagePath: string
  durationMs: number
  estimatedUsd: number
  measuredUsd?: number
  qa: Record<string, unknown>
  generationOk: boolean
  criticalFailure: boolean
  safetyReviewRequired: boolean
}

function ensureDirs() {
  for (const d of ["graphics", "prompts", "qa", "research", "blind", "strategies"]) {
    mkdirSync(path.join(OUT, d), { recursive: true })
  }
}

function writeJson(file: string, data: unknown) {
  writeFileSync(file, JSON.stringify(data, null, 2))
}

function blindId(): string {
  return `item-${randomBytes(4).toString("hex")}`
}

function loadFrozen(): FrozenCopy[] {
  const phase4 = path.join(__dirname, "results/phase4/frozen-copy.json")
  const all = JSON.parse(readFileSync(phase4, "utf8")) as FrozenCopy[]
  return all.filter((f) => (TOPICS as readonly string[]).includes(f.topicId))
}

function loadResults(): GraphicCell[] {
  const p = path.join(OUT, "graphic-results.json")
  if (!existsSync(p)) return []
  return JSON.parse(readFileSync(p, "utf8")) as GraphicCell[]
}

function saveResults(rows: GraphicCell[]) {
  writeJson(path.join(OUT, "graphic-results.json"), rows)
}

async function planFreshStrategies(frozen: FrozenCopy[]) {
  const stratPath = path.join(OUT, "strategies", "creative-strategies.json")
  type StrategyRecord = CreativeStrategy & {
    tokensUsed?: number
    adaptive?: { creative_direction_needed: boolean; reason: string }
  }
  let strategies: Record<string, StrategyRecord> = existsSync(stratPath)
    ? (JSON.parse(readFileSync(stratPath, "utf8")) as Record<string, StrategyRecord>)
    : {}

  const { planCreativeStrategyForApprovedCopyWithRetry } = await import(
    "../../lib/graphic-studio/plan-creative-strategy"
  )

  for (const f of frozen) {
    if (strategies[f.topicId]?.primaryVisualConcept) {
      console.log(`[final] Strategy already saved: ${f.topicId}`)
      continue
    }
    const budget = loadBudget(BUDGET_PATH, MAX_USD)
    const est = CONSERVATIVE_USD.creativeStrategy * 1.5
    if (!canAffordPersistent(budget, est)) {
      throw new Error("Budget exhausted before creative strategy")
    }
    console.log(`[final] Fresh creative strategy: ${f.topicId}`)
    const t0 = Date.now()
    const result = await planCreativeStrategyForApprovedCopyWithRetry({
      topic: f.topic,
      audience: f.audience,
      style: f.style,
      approvedHeadline: f.headline,
      approvedMessage: f.message,
      // Hint only — strategist may select a different approach
      visualConceptHint: f.visualConcept,
    })
    if (!result.ok) {
      throw new Error(`Strategy failed for ${f.topicId}: ${result.detail || result.reason}`)
    }

    const validated = validateCreativeStrategyForImage(result.data, {
      approvedHeadline: f.headline,
      approvedMessage: f.message,
    })
    if (!validated.ok) {
      console.warn(`[final] Strategy rejected for ${f.topicId}: ${validated.reason}`)
    }

    strategies[f.topicId] = {
      ...result.data,
      adaptive: {
        // Shadow: strategist presence implies creative_direction candidate when concepts differ
        creative_direction_needed: validated.ok
          ? conceptsMeaningfullyDiffer(f.visualConcept, result.data.primaryVisualConcept)
          : false,
        reason: validated.ok
          ? conceptsMeaningfullyDiffer(f.visualConcept, result.data.primaryVisualConcept)
            ? `Selected "${result.data.selectedConceptName}" differs from straightforward visual idea`
            : `Selected "${result.data.selectedConceptName}" is essentially the same concept as Variant A — no meaningful creative difference claimed`
          : `Strategy invalid: ${validated.reason}`,
      },
    }
    writeJson(stratPath, strategies)

    const measured = measureChatCostUsd(
      {
        prompt_tokens: Math.floor((result.data.tokensUsed || 0) * 0.6),
        completion_tokens: Math.floor((result.data.tokensUsed || 0) * 0.4),
      },
      "strong"
    )
    recordSpend(
      budget,
      `strategy:${f.topicId}`,
      est,
      measured,
      `durationMs=${Date.now() - t0}`
    )
    saveBudget(BUDGET_PATH, budget)
  }

  return strategies
}

async function generateCell(
  frozen: FrozenCopy,
  variant: (typeof VARIANTS)[number],
  strategy: (CreativeStrategy & { adaptive?: { creative_direction_needed: boolean; reason: string } }) | null,
  existing: GraphicCell[]
): Promise<GraphicCell | null> {
  const applied = applyExperimentProfile(variant)
  const snapshot = phase3ConfigSnapshot()
  const experimentId = graphicExperimentId({
    topicId: frozen.topicId,
    variant,
    model: "gpt-image-2.5-sunburst",
    promptVersion: String(snapshot.promptVersion || "lean-image-v2"),
    env: applied.env,
  })

  const prior = existing.find((r) => r.experimentId === experimentId && r.generationOk)
  if (prior && existsSync(prior.imagePath) && prior.imagePath.endsWith(".png")) {
    console.log(`[final] Skip duplicate ${frozen.topicId}/${variant} (${experimentId})`)
    return prior
  }

  const budget = loadBudget(BUDGET_PATH, MAX_USD)
  const need = CONSERVATIVE_USD.imageGenerateHigh + CONSERVATIVE_USD.qaMini
  if (!canAffordPersistent(budget, need)) {
    console.warn(`[final] Budget cannot afford ${frozen.topicId}/${variant}; remaining=$${remainingConservative(budget).toFixed(2)}`)
    return null
  }

  const { generateSafetyArtwork } = await import("../../lib/graphic-studio/generate-image")
  const { qaSafetyGraphicInspection } = await import("../../lib/graphic-studio/qa")
  const { buildImagePrompt } = await import("../../lib/graphic-studio/prompts")
  const { sharedCommunicationObjective } = await import(
    "../../lib/graphic-studio/lean-image-prompt"
  )

  // Pass strategy for both variants so objective stays identical; Variant A ignores it for visual.
  const prompt = buildImagePrompt({
    approvedHeadline: frozen.headline,
    approvedMessage: frozen.message,
    messageFormat: frozen.messageFormat,
    visualConcept: frozen.visualConcept,
    importantVisualDetails: frozen.importantVisualDetails,
    visualNotes: "",
    style: frozen.style,
    hasLogoReference: false,
    topic: frozen.topic,
    audience: frozen.audience,
    creativeStrategy: strategy,
  })

  const id = `${frozen.topicId}__${variant}`
  writeFileSync(path.join(OUT, "prompts", `${id}.txt`), prompt)

  const objective = sharedCommunicationObjective({
    strategyObjective: strategy?.whatResidentsMustUnderstand,
    headline: frozen.headline,
    message: frozen.message,
  })
  const visualDirection =
    variant === "lean_creative_direction" && strategy
      ? validateCreativeStrategyForImage(strategy, {
          approvedHeadline: frozen.headline,
          approvedMessage: frozen.message,
        }).ok
        ? (validateCreativeStrategyForImage(strategy, {
            approvedHeadline: frozen.headline,
            approvedMessage: frozen.message,
          }) as { ok: true; visualDirection: string }).visualDirection
        : frozen.visualConcept
      : frozen.visualConcept

  console.log(`[final] Image ${id}`)
  console.log(`[final]   objective: ${objective.slice(0, 80)}…`)
  console.log(`[final]   visual: ${visualDirection.slice(0, 100)}…`)
  if (strategy?.adaptive) {
    console.log(
      `[final]   adaptive(shadow): needed=${strategy.adaptive.creative_direction_needed} — ${strategy.adaptive.reason}`
    )
  }

  const t0 = Date.now()
  let artwork = await generateSafetyArtwork({
    approvedHeadline: frozen.headline,
    approvedMessage: frozen.message,
    messageFormat: frozen.messageFormat,
    visualConcept: frozen.visualConcept,
    importantVisualDetails: frozen.importantVisualDetails,
    visualNotes: "",
    style: frozen.style,
    logo: null,
    topic: frozen.topic,
    audience: frozen.audience,
    creativeStrategy: strategy,
  })

  if (
    !artwork.ok &&
    /safety system|rejected/i.test(artwork.detail || "") &&
    canAffordPersistent(loadBudget(BUDGET_PATH, MAX_USD), CONSERVATIVE_USD.imageGenerateHigh)
  ) {
    console.warn(`[final] Safety rejection on ${id}; one tempered retry`)
    applyExperimentProfile(variant)
    artwork = await generateSafetyArtwork({
      approvedHeadline: frozen.headline,
      approvedMessage: frozen.message,
      messageFormat: frozen.messageFormat,
      visualConcept: `Educational depiction: ${frozen.visualConcept}. Calm, non-graphic.`,
      importantVisualDetails: filterEssentialSafetyConstraints(frozen.importantVisualDetails),
      visualNotes: "Keep calm, educational, non-sensational.",
      style: frozen.style,
      logo: null,
      topic: frozen.topic,
      audience: frozen.audience,
      creativeStrategy: strategy,
    })
  }

  if (!artwork.ok) {
    const failPath = path.join(OUT, "graphics", `${id}.FAILED.json`)
    writeJson(failPath, { error: artwork.detail || artwork.reason, prompt })
    const failBudget = loadBudget(BUDGET_PATH, MAX_USD)
    recordSpend(
      failBudget,
      `image-failed:${id}`,
      CONSERVATIVE_USD.imageGenerateHigh,
      undefined,
      `durationMs=${Date.now() - t0}; ${artwork.detail || artwork.reason}`
    )
    saveBudget(BUDGET_PATH, failBudget)
    return {
      topicId: frozen.topicId,
      variant,
      experimentId,
      blindId: blindId(),
      prompt,
      visualDirection,
      communicationObjective: objective,
      adaptiveRecommendation: strategy?.adaptive
        ? {
            needed: strategy.adaptive.creative_direction_needed,
            reason: strategy.adaptive.reason,
          }
        : null,
      conceptsDifferFromAutonomy:
        strategy != null
          ? conceptsMeaningfullyDiffer(frozen.visualConcept, strategy.primaryVisualConcept)
          : null,
      imagePath: failPath,
      durationMs: Date.now() - t0,
      estimatedUsd: CONSERVATIVE_USD.imageGenerateHigh,
      qa: { outcome: "inspection_unavailable", pass: false },
      generationOk: false,
      criticalFailure: true,
      safetyReviewRequired: frozen.challenge === "accuracy_critical_equipment",
    }
  }

  const imagePath = path.join(OUT, "graphics", `${id}.png`)
  writeFileSync(imagePath, artwork.data.buffer)
  const measuredImage = measureImageCostUsd(
    (artwork.data as { usage?: Parameters<typeof measureImageCostUsd>[0] }).usage
  )
  const imageBudget = loadBudget(BUDGET_PATH, MAX_USD)
  recordSpend(
    imageBudget,
    `image:${id}`,
    CONSERVATIVE_USD.imageGenerateHigh,
    measuredImage,
    `durationMs=${Date.now() - t0}`
  )
  saveBudget(BUDGET_PATH, imageBudget)

  const t1 = Date.now()
  applyExperimentProfile("qa_mini")
  const qa = await qaSafetyGraphicInspection({
    artwork: artwork.data.buffer,
    approvedHeadline: frozen.headline,
    approvedMessage: frozen.message,
    hasLogo: false,
  })

  const qaBudget = loadBudget(BUDGET_PATH, MAX_USD)
  recordSpend(
    qaBudget,
    `qa-mini:${id}`,
    CONSERVATIVE_USD.qaMini,
    undefined,
    `durationMs=${Date.now() - t1}`
  )
  saveBudget(BUDGET_PATH, qaBudget)

  const qaData = qa.ok
    ? qa.data
    : { outcome: "inspection_unavailable", pass: false, issues: [qa.reason], defects: [] }
  writeJson(path.join(OUT, "qa", `${id}.json`), qaData)

  const critical =
    !qa.ok ||
    qaData.outcome === "critical_failure" ||
    (Array.isArray((qaData as { defects?: Array<{ severity: string }> }).defects) &&
      (qaData as { defects: Array<{ severity: string }> }).defects.some(
        (d) => d.severity === "critical"
      )) ||
    Boolean((qaData as { accidental_logo?: boolean }).accidental_logo)

  const b = blindId()
  writeFileSync(path.join(OUT, "blind", `${b}.png`), artwork.data.buffer)

  return {
    topicId: frozen.topicId,
    variant,
    experimentId,
    blindId: b,
    prompt,
    visualDirection,
    communicationObjective: objective,
    adaptiveRecommendation: strategy?.adaptive
      ? {
          needed: strategy.adaptive.creative_direction_needed,
          reason: strategy.adaptive.reason,
        }
      : null,
    conceptsDifferFromAutonomy:
      strategy != null
        ? conceptsMeaningfullyDiffer(frozen.visualConcept, strategy.primaryVisualConcept)
        : null,
    imagePath,
    durationMs: Date.now() - t0,
    estimatedUsd: CONSERVATIVE_USD.imageGenerateHigh + CONSERVATIVE_USD.qaMini,
    measuredUsd: measuredImage,
    qa: qaData as unknown as Record<string, unknown>,
    generationOk: true,
    criticalFailure: Boolean(critical),
    safetyReviewRequired:
      frozen.challenge === "accuracy_critical_equipment" || Boolean(critical),
  }
}

async function researchComparison(frozen: FrozenCopy[]) {
  const budget = loadBudget(BUDGET_PATH, MAX_USD)
  // Need room for 2 topics × 2 prompts; skip if less than $0.50 remaining after reserving one retry
  const need = CONSERVATIVE_USD.researchCopy * 4
  if (!canAffordPersistent(budget, need + CONSERVATIVE_USD.imageGenerateHigh * 0.25)) {
    console.warn(
      `[final] Research comparison PENDING — remaining $${remainingConservative(budget).toFixed(2)} after image priority`
    )
    writeJson(path.join(OUT, "research", "STATUS.json"), {
      status: "pending_budget",
      remainingUsd: remainingConservative(budget),
    })
    return null
  }

  const { researchSafetyGraphic } = await import("../../lib/graphic-studio/research")
  const { buildResearchPrompt } = await import("../../lib/graphic-studio/prompts")
  const results: unknown[] = []

  for (const f of frozen) {
    // Original research (no lean)
    delete process.env.SAFERU_AI_LEAN_PROMPTS
    delete process.env.SAFERU_AI_PROMPT_MODE
    applyExperimentProfile("original_saferu")
    const beforePrompt = buildResearchPrompt({
      category: "Other / Custom",
      topic: f.topic,
      audience: f.audience,
      style: f.style,
      visualNotes: "",
      includeCreativeStrategist: false,
    })
    writeFileSync(path.join(OUT, "research", `${f.topicId}__BEFORE_prompt.txt`), beforePrompt)

    let b = loadBudget(BUDGET_PATH, MAX_USD)
    if (!canAffordPersistent(b, CONSERVATIVE_USD.researchCopy)) break
    console.log(`[final] Research BEFORE: ${f.topicId}`)
    const before = await researchSafetyGraphic({
      category: "Other / Custom",
      topic: f.topic,
      audience: f.audience,
      style: f.style,
    })
    recordSpend(
      b,
      `research-before:${f.topicId}`,
      CONSERVATIVE_USD.researchCopy,
      undefined,
      before.ok ? "ok" : before.reason
    )
    saveBudget(BUDGET_PATH, b)
    writeJson(path.join(OUT, "research", `${f.topicId}__BEFORE.json`), before.ok ? before.data : before)

    // Lean research
    applyExperimentProfile("lean_research_only")
    const afterPrompt = buildResearchPrompt({
      category: "Other / Custom",
      topic: f.topic,
      audience: f.audience,
      style: f.style,
      visualNotes: "",
      includeCreativeStrategist: true,
    })
    writeFileSync(path.join(OUT, "research", `${f.topicId}__AFTER_lean_prompt.txt`), afterPrompt)

    b = loadBudget(BUDGET_PATH, MAX_USD)
    if (!canAffordPersistent(b, CONSERVATIVE_USD.researchCopy)) break
    console.log(`[final] Research AFTER lean: ${f.topicId}`)
    const after = await researchSafetyGraphic({
      category: "Other / Custom",
      topic: f.topic,
      audience: f.audience,
      style: f.style,
    })
    recordSpend(
      b,
      `research-after:${f.topicId}`,
      CONSERVATIVE_USD.researchCopy,
      undefined,
      after.ok ? "ok" : after.reason
    )
    saveBudget(BUDGET_PATH, b)
    writeJson(path.join(OUT, "research", `${f.topicId}__AFTER_lean.json`), after.ok ? after.data : after)

    results.push({
      topicId: f.topicId,
      beforeOk: before.ok,
      afterOk: after.ok,
      beforeSources: before.ok ? before.data.source_records?.length || 0 : 0,
      afterSources: after.ok ? after.data.source_records?.length || 0 : 0,
      afterCaption: after.ok ? after.data.social_caption || "" : "",
      afterAdaptive: after.ok
        ? {
            needed: after.data.creative_direction_needed,
            reason: after.data.creative_direction_reason,
          }
        : null,
      customerFacingCaptionNote:
        "Research social_caption is returned by prepare-message API but the Graphic Studio UI currently generates captions via a separate /caption endpoint after image generation — not from research social_caption.",
    })
  }

  writeJson(path.join(OUT, "research", "comparison.json"), results)
  return results
}

async function main() {
  ensureDirs()
  if (!process.env.OPENAI_API_KEY?.trim()) {
    throw new Error("OPENAI_API_KEY missing — load .env.local")
  }

  // Fresh budget ledger for this final run
  if (!existsSync(BUDGET_PATH)) {
    saveBudget(BUDGET_PATH, { maxUsd: MAX_USD, spentEstimatedUsd: 0, spentMeasuredUsd: 0, entries: [] })
  } else {
    const b = loadBudget(BUDGET_PATH, MAX_USD)
    b.maxUsd = MAX_USD
    saveBudget(BUDGET_PATH, b)
  }

  const frozen = loadFrozen()
  writeJson(path.join(OUT, "frozen-copy.json"), frozen)
  console.log(`[final] Topics: ${frozen.map((f) => f.topicId).join(", ")}`)
  console.log(`[final] Budget remaining: $${remainingConservative(loadBudget(BUDGET_PATH, MAX_USD)).toFixed(2)}`)

  const strategies = await planFreshStrategies(frozen)
  let results = loadResults()

  for (const f of frozen) {
    for (const variant of VARIANTS) {
      const cell = await generateCell(f, variant, strategies[f.topicId] || null, results)
      if (!cell) continue
      results = results.filter(
        (r) => !(r.topicId === cell.topicId && r.variant === cell.variant && r.experimentId === cell.experimentId)
      )
      // Replace any prior same topic/variant
      results = results.filter((r) => !(r.topicId === cell.topicId && r.variant === cell.variant))
      results.push(cell)
      saveResults(results)
    }
  }

  // Research comparison only if budget remains
  await researchComparison(frozen)

  const budget = loadBudget(BUDGET_PATH, MAX_USD)
  const summary = {
    maxUsd: MAX_USD,
    spentEstimatedUsd: budget.spentEstimatedUsd,
    spentMeasuredUsd: budget.spentMeasuredUsd,
    remainingConservativeUsd: remainingConservative(budget),
    cells: results.map((r) => ({
      topicId: r.topicId,
      variant: r.variant,
      generationOk: r.generationOk,
      criticalFailure: r.criticalFailure,
      safetyReviewRequired: r.safetyReviewRequired,
      conceptsDifferFromAutonomy: r.conceptsDifferFromAutonomy,
      adaptiveRecommendation: r.adaptiveRecommendation,
      qaOutcome: (r.qa as { outcome?: string }).outcome,
      estimatedUsd: r.estimatedUsd,
      measuredUsd: r.measuredUsd,
    })),
    strategyNotes: Object.fromEntries(
      Object.entries(strategies).map(([k, v]) => [
        k,
        {
          selectedConceptName: v.selectedConceptName,
          primaryVisualConcept: v.primaryVisualConcept,
          adaptive: v.adaptive,
        },
      ])
    ),
  }
  writeJson(path.join(OUT, "summary.json"), summary)
  console.log(JSON.stringify(summary, null, 2))
  console.log(`[final] Done. Estimated spent $${budget.spentEstimatedUsd.toFixed(2)} / $${MAX_USD}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
