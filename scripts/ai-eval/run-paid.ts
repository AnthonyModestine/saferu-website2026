/**
 * Operational paid evaluation runner (development only).
 *
 * Gates (ALL required to spend):
 *   SAFERU_AI_EVAL_PAID_APPROVED=1
 *   SAFERU_AI_EVAL_MAX_USD=<positive>
 *   SAFERU_AI_EVAL_EXECUTE=1          # without this, prints plan only
 *
 * Examples:
 *   npx --yes tsx scripts/ai-eval/run-paid.ts --experiment A --limit 3
 *   npx --yes tsx scripts/ai-eval/run-paid.ts --experiment D --limit 8
 *   npx --yes tsx scripts/ai-eval/run-paid.ts --experiment E --limit 4
 *   npx --yes tsx scripts/ai-eval/run-paid.ts --experiment C --limit 3
 *
 * Does NOT use customer token gates / production accounts.
 * Does NOT run unless owner explicitly sets approval + execute.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { phase3ConfigSnapshot } from "../../lib/ai-config/phase3"
import { createBudget, canAfford, reserve, settle, releaseReservation } from "./lib/budget"
import { COST_ESTIMATES_USD, estimateImageGen } from "./lib/cost-estimates"
import type { EvalRecord, EvalRunSummary } from "./lib/types"

const __dirname = path.dirname(fileURLToPath(import.meta.url))

type ExperimentId = "A" | "B" | "C" | "D" | "E"

function arg(name: string, fallback?: string): string | undefined {
  const idx = process.argv.indexOf(`--${name}`)
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1]
  return fallback
}

function loadGraphicFixtures() {
  return JSON.parse(
    readFileSync(path.join(__dirname, "fixtures/graphic-studio.json"), "utf8")
  ) as { cases: Array<{ id: string; topic: string; style: string; audience?: string }> }
}

function loadWrittenFixtures() {
  return JSON.parse(
    readFileSync(path.join(__dirname, "fixtures/written-comms.json"), "utf8")
  ) as { cases: Array<{ id: string; type: string; facts?: string[]; english?: string }> }
}

function planExperiment(experiment: ExperimentId, limit: number) {
  const graphic = loadGraphicFixtures()
  const written = loadWrittenFixtures()
  const topics = graphic.cases
    .filter((c) =>
      /carbon|scam|child|distract|weather|holiday/i.test(c.id + c.topic)
    )
    .slice(0, limit)

  if (experiment === "A") {
    // Creative intelligence: same model, 3 prompt variants × N topics
    const variants = ["A1_baseline", "A2_phase2_brief", "A3_strategist"]
    const perImage = estimateImageGen("high") + COST_ESTIMATES_USD.qaMini
    const research = COST_ESTIMATES_USD.researchStrategist
    const steps = topics.flatMap((t) =>
      variants.map((v) => ({
        id: `${t.id}:${v}`,
        estimatedUsd: perImage + (v === "A3_strategist" ? research : research * 0.6),
        topic: t.topic,
        variant: v,
      }))
    )
    return { name: "Creative intelligence (same image model)", steps }
  }

  if (experiment === "B") {
    return {
      name: "Image model comparison (requires verified 2.6 access)",
      steps: topics.flatMap((t) => [
        {
          id: `${t.id}:baseline_model`,
          estimatedUsd: estimateImageGen("high") + COST_ESTIMATES_USD.qaMini,
          topic: t.topic,
          variant: "baseline_model",
        },
        {
          id: `${t.id}:sunburst26`,
          estimatedUsd: estimateImageGen("high") + COST_ESTIMATES_USD.qaMini,
          topic: t.topic,
          variant: "sunburst26",
        },
      ]),
    }
  }

  if (experiment === "C") {
    return {
      name: "Image quality tier (same model + creative)",
      steps: topics.flatMap((t) => [
        {
          id: `${t.id}:high`,
          estimatedUsd: estimateImageGen("high") + COST_ESTIMATES_USD.qaMini,
          topic: t.topic,
          variant: "high",
        },
        {
          id: `${t.id}:xhigh`,
          estimatedUsd: estimateImageGen("xhigh") + COST_ESTIMATES_USD.qaMini,
          topic: t.topic,
          variant: "xhigh",
        },
      ]),
    }
  }

  if (experiment === "D") {
    // Visual reviewer on fixed set — prefer QA-only if images already exist; else gen+QA once
    const n = Math.min(limit, 8)
    return {
      name: "Visual reviewer calibration (mini vs strong)",
      steps: Array.from({ length: n }, (_, i) => ({
        id: `qa-pair-${i + 1}`,
        estimatedUsd: COST_ESTIMATES_USD.qaMini + COST_ESTIMATES_USD.qaStrong,
        topic: `calibration-asset-${i + 1}`,
        variant: "qa_pair",
      })),
    }
  }

  // E — writing intelligence
  const cases = written.cases
    .filter((c) =>
      /sensitive|road|event|fire|incomplete|arrest/i.test(c.id + c.type)
    )
    .slice(0, limit)
  return {
    name: "Writing intelligence (same facts, instruction variants)",
    steps: cases.flatMap((c) =>
      ["E1_baseline", "E2_professional_writing", "E3_plan", "E4_strong_model"].map((v) => ({
        id: `${c.id}:${v}`,
        estimatedUsd:
          v === "E4_strong_model"
            ? COST_ESTIMATES_USD.pressPackageStrongGate
            : COST_ESTIMATES_USD.pressPackageMini,
        topic: c.type,
        variant: v,
      }))
    ),
  }
}

async function maybeExecuteGraphicStep(step: {
  id: string
  topic: string
  variant: string
}): Promise<EvalRecord> {
  const t0 = Date.now()
  // Dynamic import keeps dry-run free of OpenAI SDK work when not executing.
  const { researchSafetyGraphic } = await import("../../lib/graphic-studio/research")
  const { generateSafetyGraphic } = await import("../../lib/graphic-studio/generate")

  // Configure env for this variant (process-local)
  const prevCreative = process.env.SAFERU_AI_CREATIVE_DIRECTION
  const prevStrategist = process.env.SAFERU_AI_CREATIVE_STRATEGIST
  const prevOptimized = process.env.SAFERU_AI_OPTIMIZED_IMAGE_PROMPT
  const prevImage = process.env.SAFERU_AI_IMAGE_EXPERIMENT

  try {
    if (step.variant.includes("baseline") || step.variant === "A1_baseline") {
      delete process.env.SAFERU_AI_CREATIVE_DIRECTION
      delete process.env.SAFERU_AI_CREATIVE_STRATEGIST
      delete process.env.SAFERU_AI_OPTIMIZED_IMAGE_PROMPT
      process.env.SAFERU_AI_IMAGE_EXPERIMENT = "baseline"
    } else if (step.variant === "A2_phase2_brief") {
      process.env.SAFERU_AI_CREATIVE_DIRECTION = "1"
      delete process.env.SAFERU_AI_CREATIVE_STRATEGIST
      delete process.env.SAFERU_AI_OPTIMIZED_IMAGE_PROMPT
    } else if (step.variant === "A3_strategist") {
      process.env.SAFERU_AI_CREATIVE_STRATEGIST = "1"
      process.env.SAFERU_AI_OPTIMIZED_IMAGE_PROMPT = "1"
    } else if (step.variant === "xhigh" || step.variant.includes("xhigh")) {
      process.env.SAFERU_AI_IMAGE_EXPERIMENT = "sunburst25_xhigh"
    } else if (step.variant === "sunburst26") {
      process.env.SAFERU_AI_IMAGE_EXPERIMENT = "sunburst26_high"
    }

    const research = await researchSafetyGraphic({
      category: "Other / Custom",
      topic: step.topic,
      audience: "General Community",
      style: "Let SaferU Decide",
    })
    if (!research.ok) {
      return {
        caseId: step.id,
        suite: "paid-graphic",
        variant: step.variant,
        modelIdentifier: "research-failed",
        promptVersion: "phase3",
        modelConfiguration: phase3ConfigSnapshot() as unknown as Record<string, unknown>,
        durationMs: Date.now() - t0,
        criticalDefects: [research.detail || research.reason],
        correctionsAttempted: 0,
        finalStatus: "failed",
      }
    }

    const gen = await generateSafetyGraphic({
      approvedHeadline: research.data.headline,
      approvedMessage: research.data.message,
      messageFormat: research.data.message_format,
      visualConcept: research.data.visual_concept,
      importantVisualDetails: research.data.important_visual_details,
      style: "Let SaferU Decide",
      creativeStrategy: research.data.creative_strategy || null,
      topic: step.topic,
    })

    const outDir = path.join(__dirname, "results", "artifacts")
    mkdirSync(outDir, { recursive: true })
    if (gen.ok) {
      const safeId = step.id.replace(/[^a-zA-Z0-9_-]/g, "_")
      writeFileSync(
        path.join(outDir, `${safeId}.prompt.txt`),
        gen.data.promptUsed || "(no prompt captured)"
      )
      // Store data URL separately (large) — anonymized fixture output only
      writeFileSync(path.join(outDir, `${safeId}.image.txt`), gen.data.imageDataUrl.slice(0, 200) + "…[truncated]")
    }

    return {
      caseId: step.id,
      suite: "paid-graphic",
      variant: step.variant,
      modelIdentifier: gen.ok ? gen.data.generationModel : "failed",
      promptVersion: String((phase3ConfigSnapshot() as { promptVersion?: string }).promptVersion || ""),
      modelConfiguration: phase3ConfigSnapshot() as unknown as Record<string, unknown>,
      durationMs: Date.now() - t0,
      criticalDefects: gen.ok ? [] : [gen.detail || gen.reason],
      correctionsAttempted: gen.ok ? gen.data.correctionsAttempted || 0 : 0,
      finalStatus: gen.ok ? (gen.data.qaPassed ? "passed" : "failed") : "failed",
      notes: gen.ok ? [`inspection=${gen.data.inspectionOutcome}`] : undefined,
      qualityReview: gen.ok
        ? { qaPassed: gen.data.qaPassed, issues: gen.data.qaIssues }
        : undefined,
    }
  } finally {
    if (prevCreative === undefined) delete process.env.SAFERU_AI_CREATIVE_DIRECTION
    else process.env.SAFERU_AI_CREATIVE_DIRECTION = prevCreative
    if (prevStrategist === undefined) delete process.env.SAFERU_AI_CREATIVE_STRATEGIST
    else process.env.SAFERU_AI_CREATIVE_STRATEGIST = prevStrategist
    if (prevOptimized === undefined) delete process.env.SAFERU_AI_OPTIMIZED_IMAGE_PROMPT
    else process.env.SAFERU_AI_OPTIMIZED_IMAGE_PROMPT = prevOptimized
    if (prevImage === undefined) delete process.env.SAFERU_AI_IMAGE_EXPERIMENT
    else process.env.SAFERU_AI_IMAGE_EXPERIMENT = prevImage
  }
}

async function main() {
  const approved = process.env.SAFERU_AI_EVAL_PAID_APPROVED?.trim() === "1"
  const execute = process.env.SAFERU_AI_EVAL_EXECUTE?.trim() === "1"
  const maxUsd = Number(process.env.SAFERU_AI_EVAL_MAX_USD || "0")
  const experiment = (arg("experiment", "A") || "A").toUpperCase() as ExperimentId
  const limit = Number(arg("limit", "3") || "3")
  const snapshot = phase3ConfigSnapshot()

  if (!["A", "B", "C", "D", "E"].includes(experiment)) {
    console.error(JSON.stringify({ ok: false, error: "Invalid --experiment. Use A|B|C|D|E." }))
    process.exit(2)
  }

  const plan = planExperiment(experiment, limit)
  const estimatedTotal = plan.steps.reduce((s, x) => s + x.estimatedUsd, 0)

  if (!approved) {
    console.error(
      JSON.stringify(
        {
          ok: false,
          error:
            "Paid eval blocked. Set SAFERU_AI_EVAL_PAID_APPROVED=1 after reviewing cost estimate.",
          experiment,
          planName: plan.name,
          steps: plan.steps.length,
          estimatedTotalUsd: Number(estimatedTotal.toFixed(2)),
          costSource: "estimated",
          config: snapshot,
        },
        null,
        2
      )
    )
    process.exit(2)
  }

  if (!(maxUsd > 0)) {
    console.error(
      JSON.stringify({
        ok: false,
        error: "Set SAFERU_AI_EVAL_MAX_USD to a positive budget cap.",
      })
    )
    process.exit(2)
  }

  if (estimatedTotal > maxUsd) {
    console.error(
      JSON.stringify({
        ok: false,
        error: `Plan estimate $${estimatedTotal.toFixed(2)} exceeds cap $${maxUsd}. Lower --limit.`,
        estimatedTotalUsd: Number(estimatedTotal.toFixed(2)),
        maxUsd,
      })
    )
    process.exit(2)
  }

  if (!execute) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          mode: "plan_only",
          message:
            "Approval + budget OK. Set SAFERU_AI_EVAL_EXECUTE=1 to run live generations under the cap.",
          experiment,
          planName: plan.name,
          steps: plan.steps,
          estimatedTotalUsd: Number(estimatedTotal.toFixed(2)),
          costSource: "estimated",
          config: snapshot,
        },
        null,
        2
      )
    )
    process.exit(0)
  }

  if (!process.env.OPENAI_API_KEY?.trim()) {
    console.error(JSON.stringify({ ok: false, error: "OPENAI_API_KEY missing" }))
    process.exit(2)
  }

  const budget = createBudget(maxUsd)
  const startedAt = new Date().toISOString()
  const records: EvalRecord[] = []

  for (const step of plan.steps) {
    if (!canAfford(budget, step.estimatedUsd)) {
      console.warn(
        JSON.stringify({
          stopped: true,
          reason: "budget_cap",
          nextStep: step.id,
          spentUsd: budget.spentUsd,
          maxUsd,
        })
      )
      break
    }
    if (!reserve(budget, step.id, step.estimatedUsd)) break

    try {
      if (experiment === "E" || experiment === "D") {
        // Writing/QA-only execution hooks: record plan step as skipped-live until specialized runners expand.
        releaseReservation(budget, step.id)
        records.push({
          caseId: step.id,
          suite: experiment === "E" ? "paid-writing" : "paid-qa",
          variant: step.variant,
          modelIdentifier: "manual-or-extension",
          promptVersion: "phase3",
          modelConfiguration: snapshot as unknown as Record<string, unknown>,
          durationMs: 0,
          criticalDefects: [],
          correctionsAttempted: 0,
          finalStatus: "skipped",
          notes: [
            "Graphic experiments A/B/C execute live. D/E live loops are scaffolded — extend with fixed assets / press fixtures before enabling spend.",
          ],
          costUsd: { amount: 0, source: "estimated" },
        })
        continue
      }

      const record = await maybeExecuteGraphicStep(step)
      settle(budget, step.id, step.estimatedUsd)
      record.costUsd = { amount: step.estimatedUsd, source: "estimated" }
      records.push(record)
    } catch (err) {
      releaseReservation(budget, step.id)
      records.push({
        caseId: step.id,
        suite: "paid-graphic",
        variant: step.variant,
        modelIdentifier: "error",
        promptVersion: "phase3",
        modelConfiguration: {},
        durationMs: 0,
        criticalDefects: [err instanceof Error ? err.message : String(err)],
        correctionsAttempted: 0,
        finalStatus: "failed",
      })
    }
  }

  const summary: EvalRunSummary = {
    runId: `paid-${experiment}-${Date.now()}`,
    startedAt,
    finishedAt: new Date().toISOString(),
    mode: "paid",
    baselineVariant: "baseline",
    candidateVariant: experiment,
    records,
  }

  const outDir = path.join(__dirname, "results")
  mkdirSync(outDir, { recursive: true })
  const outPath = path.join(outDir, `${summary.runId}.json`)
  writeFileSync(outPath, JSON.stringify(summary, null, 2))

  console.log(
    JSON.stringify(
      {
        ok: true,
        mode: "executed",
        outPath,
        spentUsdEstimated: Number(budget.spentUsd.toFixed(2)),
        maxUsd,
        records: records.length,
        passed: records.filter((r) => r.finalStatus === "passed").length,
        failed: records.filter((r) => r.finalStatus === "failed").length,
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
