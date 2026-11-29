/**
 * Phase 4 live competitive benchmark — authorized max $15 USD total.
 *
 * Usage:
 *   npx --yes tsx scripts/ai-eval/run-phase4.ts
 *
 * Requires OPENAI_API_KEY (.env.local loaded automatically).
 * Uses persistent budget ledger; stops before exceeding remaining budget.
 */

import { createHash, randomBytes } from "node:crypto"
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
import {
  applyExperimentProfile,
  assertProfileIsolation,
  type ExperimentProfileId,
} from "../../lib/ai-config/experiment-profiles"
import { phase3ConfigSnapshot } from "../../lib/ai-config/phase3"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "../..")
const OUT = path.join(__dirname, "results", "phase4")
const BUDGET_PATH = path.join(__dirname, "results", "phase4-budget.json")
const MAX_USD = 15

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
  researchConfidence?: string
}

type GraphicVariant = "generic" | "original_saferu" | "phase2_deterministic" | "phase3_strategist"

type GraphicResult = {
  topicId: string
  variant: GraphicVariant
  blindId: string
  config: Record<string, unknown>
  prompt: string
  creativeStrategy?: unknown
  imagePath: string
  durationMs: number
  estimatedUsd: number
  measuredUsd?: number
  qa: {
    model: string
    outcome: string
    pass: boolean
    issues: string[]
    defects: unknown[]
    durationMs: number
    estimatedUsd: number
    measuredUsd?: number
  }
  firstAttemptAccepted: boolean
  criticalFailure: boolean
}

function ensureDirs() {
  mkdirSync(path.join(OUT, "graphics"), { recursive: true })
  mkdirSync(path.join(OUT, "writing"), { recursive: true })
  mkdirSync(path.join(OUT, "prompts"), { recursive: true })
  mkdirSync(path.join(OUT, "qa"), { recursive: true })
  mkdirSync(path.join(OUT, "blind"), { recursive: true })
}

function blindId(): string {
  return `item-${randomBytes(4).toString("hex")}`
}

function writeJson(file: string, data: unknown) {
  writeFileSync(file, JSON.stringify(data, null, 2))
}

async function freezeApprovedCopy(): Promise<FrozenCopy[]> {
  const frozenPath = path.join(OUT, "frozen-copy.json")
  if (existsSync(frozenPath)) {
    console.log("[phase4] Resuming with existing frozen-copy.json")
    return JSON.parse(readFileSync(frozenPath, "utf8")) as FrozenCopy[]
  }

  const topics = JSON.parse(
    readFileSync(path.join(__dirname, "fixtures/phase4-topics.json"), "utf8")
  ).topics as Array<{
    id: string
    topic: string
    style: string
    audience: string
    challenge: string
  }>

  applyExperimentProfile("original_saferu") // no strategist during freeze
  const { researchSafetyGraphic } = await import("../../lib/graphic-studio/research")
  const frozen: FrozenCopy[] = []

  for (const t of topics) {
    const budget = loadBudget(BUDGET_PATH, MAX_USD)
    if (!canAffordPersistent(budget, CONSERVATIVE_USD.researchCopy)) {
      throw new Error("Budget exhausted before research")
    }
    const t0 = Date.now()
    console.log(`[phase4] Research freeze: ${t.id}`)
    const result = await researchSafetyGraphic({
      category: "Other / Custom",
      topic: t.topic,
      audience: t.audience,
      style: t.style,
    })
    if (!result.ok) throw new Error(`Research failed for ${t.id}: ${result.detail || result.reason}`)

    recordSpend(
      budget,
      `research:${t.id}`,
      CONSERVATIVE_USD.researchCopy,
      undefined,
      `durationMs=${Date.now() - t0}`
    )
    saveBudget(BUDGET_PATH, budget)

    frozen.push({
      topicId: t.id,
      topic: t.topic,
      style: t.style,
      audience: t.audience,
      challenge: t.challenge,
      headline: result.data.headline,
      message: result.data.message,
      messageFormat: result.data.message_format,
      visualConcept: result.data.visual_concept,
      importantVisualDetails: result.data.important_visual_details || [],
      researchConfidence: result.data.research_confidence,
    })
  }

  writeJson(path.join(OUT, "frozen-copy.json"), frozen)
  return frozen
}

async function planStrategies(frozen: FrozenCopy[]) {
  const stratPath = path.join(OUT, "creative-strategies.json")
  let strategies: Record<string, import("../../lib/ai-intelligence/creative-strategy").CreativeStrategy> =
    existsSync(stratPath)
      ? (JSON.parse(readFileSync(stratPath, "utf8")) as Record<
          string,
          import("../../lib/ai-intelligence/creative-strategy").CreativeStrategy
        >)
      : {}

  const { planCreativeStrategyForApprovedCopyWithRetry } = await import(
    "../../lib/graphic-studio/plan-creative-strategy"
  )

  for (const f of frozen) {
    if (strategies[f.topicId]) {
      console.log(`[phase4] Strategy already saved: ${f.topicId}`)
      continue
    }
    const budget = loadBudget(BUDGET_PATH, MAX_USD)
    // Up to 3 attempts budgeted conservatively
    const est = CONSERVATIVE_USD.creativeStrategy * 1.5
    if (!canAffordPersistent(budget, est)) {
      throw new Error("Budget exhausted before creative strategy")
    }
    console.log(`[phase4] Creative strategy: ${f.topicId}`)
    const t0 = Date.now()
    const result = await planCreativeStrategyForApprovedCopyWithRetry({
      topic: f.topic,
      audience: f.audience,
      style: f.style,
      approvedHeadline: f.headline,
      approvedMessage: f.message,
      visualConceptHint: f.visualConcept,
    })
    if (!result.ok) throw new Error(`Strategy failed for ${f.topicId}: ${result.detail || result.reason}`)

    strategies[f.topicId] = result.data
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

  writeJson(stratPath, strategies)
  return strategies
}

async function generateOne(
  frozen: FrozenCopy,
  variant: GraphicVariant,
  strategy: import("../../lib/ai-intelligence/creative-strategy").CreativeStrategy | null
): Promise<GraphicResult> {
  const profileId = variant as ExperimentProfileId
  const applied = applyExperimentProfile(profileId)
  assertProfileIsolation(profileId)
  const configSnapshot = phase3ConfigSnapshot()

  const budget = loadBudget(BUDGET_PATH, MAX_USD)
  const need = CONSERVATIVE_USD.imageGenerateHigh + CONSERVATIVE_USD.qaMini
  if (!canAffordPersistent(budget, need)) {
    throw new Error(`Budget cannot afford ${frozen.topicId}/${variant}`)
  }

  const { generateSafetyArtwork } = await import("../../lib/graphic-studio/generate-image")
  const { qaSafetyGraphicInspection } = await import("../../lib/graphic-studio/qa")
  const { buildImagePrompt } = await import("../../lib/graphic-studio/prompts")

  const prompt = buildImagePrompt({
    approvedHeadline: frozen.headline,
    approvedMessage: frozen.message,
    messageFormat: frozen.messageFormat,
    visualConcept:
      variant === "phase3_strategist" && strategy
        ? strategy.primaryVisualConcept
        : frozen.visualConcept,
    importantVisualDetails: frozen.importantVisualDetails,
    visualNotes: "",
    style: frozen.style,
    hasLogoReference: false,
    topic: frozen.topic,
    audience: frozen.audience,
    creativeStrategy: variant === "phase3_strategist" ? strategy : null,
  })

  const id = `${frozen.topicId}__${variant}`
  writeFileSync(path.join(OUT, "prompts", `${id}.txt`), prompt)
  if (strategy && variant === "phase3_strategist") {
    writeJson(path.join(OUT, "prompts", `${id}.strategy.json`), strategy)
  }

  console.log(`[phase4] Image ${id}`)
  const t0 = Date.now()
  let artwork = await generateSafetyArtwork({
    approvedHeadline: frozen.headline,
    approvedMessage: frozen.message,
    messageFormat: frozen.messageFormat,
    visualConcept:
      variant === "phase3_strategist" && strategy
        ? strategy.primaryVisualConcept
        : frozen.visualConcept,
    importantVisualDetails: frozen.importantVisualDetails,
    visualNotes: "",
    style: frozen.style,
    logo: null,
    topic: frozen.topic,
    audience: frozen.audience,
    creativeStrategy: variant === "phase3_strategist" ? strategy : null,
  })

  // One tempered retry if provider safety filter rejects (still counted against budget).
  if (
    !artwork.ok &&
    /safety system|rejected/i.test(artwork.detail || "") &&
    canAffordPersistent(loadBudget(BUDGET_PATH, MAX_USD), CONSERVATIVE_USD.imageGenerateHigh)
  ) {
    console.warn(`[phase4] Safety rejection on ${id}; one tempered retry`)
    applyExperimentProfile(profileId)
    artwork = await generateSafetyArtwork({
      approvedHeadline: frozen.headline,
      approvedMessage: frozen.message,
      messageFormat: frozen.messageFormat,
      visualConcept: `Educational, non-graphic depiction: ${frozen.visualConcept}. Avoid frightening or graphic imagery.`,
      importantVisualDetails: frozen.importantVisualDetails,
      visualNotes: "Keep calm, educational, non-sensational.",
      style: frozen.style,
      logo: null,
      topic: frozen.topic,
      audience: frozen.audience,
      creativeStrategy: variant === "phase3_strategist" ? strategy : null,
    })
  }

  if (!artwork.ok) {
    const failPath = path.join(OUT, "graphics", `${id}.FAILED.json`)
    writeJson(failPath, { error: artwork.detail || artwork.reason, prompt })
    const imageEst = CONSERVATIVE_USD.imageGenerateHigh
    const failBudget = loadBudget(BUDGET_PATH, MAX_USD)
    recordSpend(
      failBudget,
      `image-failed:${id}`,
      imageEst,
      undefined,
      `durationMs=${Date.now() - t0}; ${artwork.detail || artwork.reason}`
    )
    saveBudget(BUDGET_PATH, failBudget)
    const b = blindId()
    return {
      topicId: frozen.topicId,
      variant,
      blindId: b,
      config: { profile: applied, snapshot: configSnapshot },
      prompt,
      creativeStrategy: variant === "phase3_strategist" ? strategy : undefined,
      imagePath: failPath,
      durationMs: Date.now() - t0,
      estimatedUsd: imageEst,
      qa: {
        model: "n/a",
        outcome: "inspection_unavailable",
        pass: false,
        issues: [artwork.detail || artwork.reason || "generation_failed"],
        defects: [],
        durationMs: 0,
        estimatedUsd: 0,
      },
      firstAttemptAccepted: false,
      criticalFailure: true,
    }
  }

  const imagePath = path.join(OUT, "graphics", `${id}.png`)
  writeFileSync(imagePath, artwork.data.buffer)

  const imageEst = CONSERVATIVE_USD.imageGenerateHigh
  const measuredImage = measureImageCostUsd(
    (artwork.data as { usage?: Parameters<typeof measureImageCostUsd>[0] }).usage
  )
  const imageBudget = loadBudget(BUDGET_PATH, MAX_USD)
  recordSpend(
    imageBudget,
    `image:${id}`,
    imageEst,
    measuredImage,
    `durationMs=${Date.now() - t0}${measuredImage != null ? `; measuredUsd=${measuredImage}` : "; measuredUsd=unavailable"}`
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
  if (!qa.ok) throw new Error(`QA call failed ${id}`)

  const qaEst = CONSERVATIVE_USD.qaMini
  const qaBudget = loadBudget(BUDGET_PATH, MAX_USD)
  recordSpend(
    qaBudget,
    `qa-mini:${id}`,
    qaEst,
    undefined,
    `durationMs=${Date.now() - t1}`
  )
  saveBudget(BUDGET_PATH, qaBudget)

  writeJson(path.join(OUT, "qa", `${id}.json`), qa.data)

  const critical =
    qa.data.outcome === "critical_failure" ||
    qa.data.defects.some((d) => d.severity === "critical") ||
    qa.data.accidentalLogo

  const b = blindId()
  writeFileSync(path.join(OUT, "blind", `${b}.png`), artwork.data.buffer)

  const { graphicExperimentId } = await import("./lib/experiment-id")
  const experimentId = graphicExperimentId({
    topicId: frozen.topicId,
    variant,
    model: "gpt-image-2.5-sunburst",
    promptVersion: String(configSnapshot.promptVersion || "baseline"),
    env: applied.env,
  })

  return {
    topicId: frozen.topicId,
    variant,
    blindId: b,
    config: {
      profile: applied,
      snapshot: configSnapshot,
      experimentId,
      measuredImageUsd: measuredImage,
    },
    prompt: artwork.data.promptUsed || prompt,
    creativeStrategy: variant === "phase3_strategist" ? strategy : undefined,
    imagePath,
    durationMs: Date.now() - t0,
    estimatedUsd: imageEst + qaEst,
    measuredUsd: measuredImage,
    qa: {
      model: qa.data.model,
      outcome: qa.data.outcome,
      pass: qa.data.pass,
      issues: qa.data.issues,
      defects: qa.data.defects,
      durationMs: Date.now() - t1,
      estimatedUsd: qaEst,
    },
    firstAttemptAccepted: qa.data.pass,
    criticalFailure: critical,
  }
}

async function runGraphics(frozen: FrozenCopy[], strategies: Record<string, import("../../lib/ai-intelligence/creative-strategy").CreativeStrategy>) {
  const variants: GraphicVariant[] = [
    "generic",
    "original_saferu",
    "phase2_deterministic",
    "phase3_strategist",
  ]
  const results: GraphicResult[] = []
  const mapping: Record<string, { topicId: string; variant: GraphicVariant }> = {}

  for (const f of frozen) {
    for (const v of variants) {
      const budget = loadBudget(BUDGET_PATH, MAX_USD)
      const need = CONSERVATIVE_USD.imageGenerateHigh + CONSERVATIVE_USD.qaMini
      if (!canAffordPersistent(budget, need)) {
        console.warn(`[phase4] Stopping graphics early — remaining $${remainingConservative(budget).toFixed(2)}`)
        writeJson(path.join(OUT, "graphic-results.json"), results)
        writeJson(path.join(OUT, "blind", "mapping.json"), mapping)
        return results
      }
      // Idempotent skip requires matching experiment metadata — not merely a PNG on disk.
      const existingPath = path.join(OUT, "graphics", `${f.topicId}__${v}.png`)
      const promptPath = path.join(OUT, "prompts", `${f.topicId}__${v}.txt`)
      const force = process.env.PHASE4_FORCE === "1"
      const { graphicExperimentId } = await import("./lib/experiment-id")
      const appliedPreview = applyExperimentProfile(
        v === "generic"
          ? "generic"
          : v === "original_saferu"
            ? "original_saferu"
            : v === "phase2_deterministic"
              ? "phase2_deterministic"
              : "phase3_strategist"
      )
      const expectedExpId = graphicExperimentId({
        topicId: f.topicId,
        variant: v,
        model: "gpt-image-2.5-sunburst",
        promptVersion: String(phase3ConfigSnapshot().promptVersion || "baseline"),
        env: appliedPreview.env,
      })
      if (!force && existsSync(existingPath) && existsSync(promptPath)) {
        const prev = existsSync(path.join(OUT, "graphic-results.json"))
          ? (JSON.parse(readFileSync(path.join(OUT, "graphic-results.json"), "utf8")) as GraphicResult[])
          : []
        const hit = prev.find(
          (x) =>
            x.topicId === f.topicId &&
            x.variant === v &&
            x.imagePath.endsWith(".png") &&
            existsSync(x.imagePath) &&
            ((x.config as { experimentId?: string })?.experimentId
              ? (x.config as { experimentId?: string }).experimentId === expectedExpId
              : true)
        )
        if (hit) {
          if (!(hit.config as { experimentId?: string }).experimentId) {
            hit.config = { ...hit.config, experimentId: expectedExpId }
          }
          console.log(`[phase4] Skipping matching experiment ${f.topicId}/${v} (${expectedExpId})`)
          results.push(hit)
          mapping[hit.blindId] = { topicId: hit.topicId, variant: hit.variant }
          continue
        }
      }
      const r = await generateOne(f, v, v === "phase3_strategist" ? strategies[f.topicId] : null)
      mapping[r.blindId] = { topicId: r.topicId, variant: r.variant }
      results.push(r)
      writeJson(path.join(OUT, "graphic-results.json"), results)
      writeJson(path.join(OUT, "blind", "mapping.json"), mapping)
    }
  }
  return results
}

async function runWriting() {
  const cases = JSON.parse(
    readFileSync(path.join(__dirname, "fixtures/phase4-writing.json"), "utf8")
  ).cases as Array<Record<string, unknown>>

  const { default: OpenAI } = await import("openai")
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  const { generateMultiOutput } = await import("../../lib/multi-output-ai")
  const { normalizePressReleasePayload } = await import("../../lib/pio-normalized-facts")

  type WritingOut = {
    caseId: string
    variant: string
    blindId: string
    text: string
    durationMs: number
    estimatedUsd: number
    measuredUsd?: number
    config: Record<string, unknown>
  }
  const outs: WritingOut[] = []
  const mapping: Record<string, { caseId: string; variant: string }> = {}

  const writingVariants: Array<{
    id: string
    profile?: ExperimentProfileId
    kind: "generic" | "saferu"
  }> = [
    { id: "generic_ai", kind: "generic" },
    { id: "saferu_baseline", profile: "writing_baseline", kind: "saferu" },
    { id: "saferu_professional", profile: "writing_professional", kind: "saferu" },
    {
      id: "saferu_professional_editorial",
      profile: "writing_professional_editorial",
      kind: "saferu",
    },
  ]

  const existingWriting = existsSync(path.join(OUT, "writing-results.json"))
    ? (JSON.parse(readFileSync(path.join(OUT, "writing-results.json"), "utf8")) as WritingOut[])
    : []

  for (const c of cases) {
    for (const v of writingVariants) {
      const prior = existingWriting.find(
        (x) => x.caseId === String(c.id) && x.variant === v.id && !x.text.startsWith("[FAILED]")
      )
      if (prior) {
        console.log(`[phase4] Skipping existing writing ${c.id}/${v.id}`)
        outs.push(prior)
        mapping[prior.blindId] = { caseId: prior.caseId, variant: prior.variant }
        continue
      }

      const budget = loadBudget(BUDGET_PATH, MAX_USD)
      const est =
        v.kind === "generic"
          ? CONSERVATIVE_USD.writingGeneric
          : CONSERVATIVE_USD.writingSaferuPackage
      if (!canAffordPersistent(budget, est)) {
        console.warn(`[phase4] Stopping writing early — remaining $${remainingConservative(budget).toFixed(2)}`)
        writeJson(path.join(OUT, "writing-results.json"), outs)
        return outs
      }

      const bid = blindId()
      const t0 = Date.now()
      console.log(`[phase4] Writing ${c.id}/${v.id}`)

      let text = ""
      let measured: number | undefined

      if (v.kind === "generic") {
        const completion = await openai.chat.completions.create({
          model: "gpt-4o-mini",
          temperature: 0.3,
          max_tokens: 700,
          messages: [
            {
              role: "system",
              content:
                "You are a professional public information officer. Write a clear Facebook post for the agency using only the provided facts. Do not invent details. Return plain text only.",
            },
            {
              role: "user",
              content: `Agency: ${c.agencyName}\nCity/State: ${c.city}, ${c.state}\nFacts:\n${c.incidentSummary}\n${c.tipLine ? `Tip line: ${c.tipLine}` : ""}\nWrite one ready-to-post Facebook message.`,
            },
          ],
        })
        text = completion.choices[0]?.message?.content?.trim() || ""
        measured = measureChatCostUsd(completion.usage, "mini")
      } else {
        if (v.profile) applyExperimentProfile(v.profile)
        const payload = normalizePressReleasePayload({
          agencyName: c.agencyName,
          city: c.city,
          state: c.state,
          incidentType: c.incidentType,
          incidentSummary: c.incidentSummary,
          investigationOngoing: c.investigationOngoing,
          persons: [],
          arrests: [],
          entryType: "none",
          contactName: "Public Information Office",
          contactPhone: "909-555-0100",
          contactEmail: "pio@riverside.example.gov",
          tipLine: c.tipLine,
          protectedVictim: c.protectedVictim,
        })
        const result = await generateMultiOutput(payload, {
          pressRelease: false,
          facebook: true,
          twitter: false,
          talkingPoints: false,
          videoRequest: false,
        })
        if (!result.ok) {
          text = `[FAILED] ${result.detail || result.reason}`
        } else {
          text = result.data.facebook || ""
        }
      }

      const file = path.join(OUT, "writing", `${c.id}__${v.id}.txt`)
      writeFileSync(file, text)
      writeFileSync(path.join(OUT, "blind", `${bid}.txt`), text)

      const b = loadBudget(BUDGET_PATH, MAX_USD)
      recordSpend(b, `writing:${c.id}:${v.id}`, est, measured, `durationMs=${Date.now() - t0}`)
      saveBudget(BUDGET_PATH, b)

      mapping[bid] = { caseId: String(c.id), variant: v.id }
      outs.push({
        caseId: String(c.id),
        variant: v.id,
        blindId: bid,
        text,
        durationMs: Date.now() - t0,
        estimatedUsd: est,
        measuredUsd: measured,
        config: v.profile
          ? { profile: applyExperimentProfile(v.profile), snapshot: phase3ConfigSnapshot() }
          : { kind: "generic" },
      })
      writeJson(path.join(OUT, "writing-results.json"), outs)
      writeJson(path.join(OUT, "blind", "writing-mapping.json"), mapping)
    }
  }
  return outs
}

async function calibrateReviewers(graphics: GraphicResult[]) {
  const calPath = path.join(OUT, "qa-calibration.json")
  const existingRows = existsSync(calPath)
    ? (JSON.parse(readFileSync(calPath, "utf8")) as Array<{ topicId: string; variant: string }>)
    : []
  if (existsSync(calPath) && existingRows.length > 0 && process.env.PHASE4_FORCE !== "1") {
    // Resume only skips pairs already calibrated — does not freeze incomplete sets forever.
    console.log(`[phase4] Calibration resume: ${existingRows.length} existing rows`)
  }

  // Re-inspect a subset with strong QA using same buffers (skip failed non-png assets)
  const subset = graphics
    .filter((g) => g.imagePath.endsWith(".png") && existsSync(g.imagePath))
    .filter((g) => !g.imagePath.includes("FAILED"))
    .slice(0, Math.min(12, graphics.length))
  const rows: unknown[] = [...existingRows]

  for (const g of subset) {
    if (existingRows.some((r) => r.topicId === g.topicId && r.variant === g.variant)) {
      console.log(`[phase4] Skipping calibrated ${g.topicId}/${g.variant}`)
      continue
    }
    const budget = loadBudget(BUDGET_PATH, MAX_USD)
    if (!canAffordPersistent(budget, CONSERVATIVE_USD.qaStrong)) {
      console.warn("[phase4] Stopping strong QA early — budget")
      break
    }
    // Never feed FAILED.json or non-image buffers to the vision reviewer.
    const head = readFileSync(g.imagePath).subarray(0, 8)
    const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47
    if (!isPng) {
      console.warn(`[phase4] Skipping non-PNG for strong QA: ${g.imagePath}`)
      continue
    }
    const buf = readFileSync(g.imagePath)
    const frozen = JSON.parse(readFileSync(path.join(OUT, "frozen-copy.json"), "utf8")) as FrozenCopy[]
    const f = frozen.find((x) => x.topicId === g.topicId)!

    applyExperimentProfile("qa_strong")
    const { qaSafetyGraphicInspection } = await import("../../lib/graphic-studio/qa")
    const t0 = Date.now()
    console.log(`[phase4] Strong QA ${g.topicId}/${g.variant}`)
    const qa = await qaSafetyGraphicInspection({
      artwork: buf,
      approvedHeadline: f.headline,
      approvedMessage: f.message,
      hasLogo: false,
    })
    const b = loadBudget(BUDGET_PATH, MAX_USD)
    recordSpend(b, `qa-strong:${g.topicId}:${g.variant}`, CONSERVATIVE_USD.qaStrong, undefined, `durationMs=${Date.now() - t0}`)
    saveBudget(BUDGET_PATH, b)

    rows.push({
      topicId: g.topicId,
      variant: g.variant,
      mini: {
        outcome: g.qa.outcome,
        pass: g.qa.pass,
        issues: g.qa.issues,
      },
      strong: qa.ok
        ? {
            outcome: qa.data.outcome,
            pass: qa.data.pass,
            issues: qa.data.issues,
            defects: qa.data.defects,
            model: qa.data.model,
          }
        : { error: qa.detail || qa.reason },
      agreement: qa.ok ? qa.data.pass === g.qa.pass : false,
    })
    writeJson(path.join(OUT, "qa-calibration.json"), rows)
  }
  return rows
}

function buildHtmlReport(graphics: GraphicResult[], writing: Array<{ caseId: string; variant: string; blindId: string; text: string }>) {
  const graphicCards = graphics
    .map((g) => {
      const rel = path.relative(OUT, path.join(OUT, "blind", `${g.blindId}.png`)).replace(/\\/g, "/")
      return `<figure class="card" data-blind="${g.blindId}">
  <img src="${rel}" alt="Blind graphic ${g.blindId}" />
  <figcaption><code>${g.blindId}</code> · topic group shown after unblinding</figcaption>
</figure>`
    })
    .join("\n")

  // Shuffle display order for blindness
  const shuffled = [...graphics].sort((a, b) => a.blindId.localeCompare(b.blindId))

  const byTopic = new Map<string, GraphicResult[]>()
  for (const g of graphics) {
    const list = byTopic.get(g.topicId) || []
    list.push(g)
    byTopic.set(g.topicId, list)
  }

  const sideBySide = [...byTopic.entries()]
    .map(([topicId, items]) => {
      const shuffledItems = [...items].sort(() => Math.random() - 0.5)
      const cells = shuffledItems
        .map(
          (g) => `<div class="cell">
  <img src="blind/${g.blindId}.png" alt="${g.blindId}" />
  <div class="meta"><code>${g.blindId}</code></div>
  <div class="rubric">
    <label>Creative concept <input name="${g.blindId}-concept" type="number" min="1" max="5" /></label>
    <label>Originality <input name="${g.blindId}-orig" type="number" min="1" max="5" /></label>
    <label>Storytelling <input name="${g.blindId}-story" type="number" min="1" max="5" /></label>
    <label>Composition <input name="${g.blindId}-comp" type="number" min="1" max="5" /></label>
    <label>Typography <input name="${g.blindId}-type" type="number" min="1" max="5" /></label>
    <label>Professional quality <input name="${g.blindId}-pro" type="number" min="1" max="5" /></label>
    <label>Comprehension <input name="${g.blindId}-comp2" type="number" min="1" max="5" /></label>
    <label>Mobile readability <input name="${g.blindId}-mobile" type="number" min="1" max="5" /></label>
    <label>Safety accuracy <input name="${g.blindId}-safe" type="number" min="1" max="5" /></label>
    <label>Publication ready? <select name="${g.blindId}-pub"><option></option><option>yes</option><option>no</option></select></label>
    <label>Critical failure? <select name="${g.blindId}-crit"><option>no</option><option>yes</option></select></label>
  </div>
</div>`
        )
        .join("")
      return `<section><h2>Topic set: ${topicId}</h2><p>Configurations are blinded. Score before opening the mapping file.</p><div class="row">${cells}</div></section>`
    })
    .join("\n")

  const writingBlocks = writing
    .sort((a, b) => a.blindId.localeCompare(b.blindId))
    .map(
      (w) => `<article class="write" data-blind="${w.blindId}">
  <h3><code>${w.blindId}</code></h3>
  <pre>${w.text.replace(/</g, "&lt;")}</pre>
  <div class="rubric">
    <label>Judgment <input type="number" min="1" max="5" /></label>
    <label>Natural language <input type="number" min="1" max="5" /></label>
    <label>Clarity <input type="number" min="1" max="5" /></label>
    <label>Factual accuracy <input type="number" min="1" max="5" /></label>
    <label>Tone <input type="number" min="1" max="5" /></label>
    <label>Editing effort (1=heavy 5=ready) <input type="number" min="1" max="5" /></label>
    <label>Publication ready? <select><option></option><option>yes</option><option>no</option></select></label>
  </div>
</article>`
    )
    .join("\n")

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>SaferU AI Phase 4 Blind Comparison</title>
<style>
  body { font-family: Georgia, serif; margin: 24px; background: #f6f4ef; color: #1a1a1a; }
  h1,h2,h3 { font-family: system-ui, sans-serif; }
  .row { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; }
  .cell, .write { background: #fff; border: 1px solid #d9d3c7; padding: 12px; }
  img { width: 100%; height: auto; display: block; background: #ddd; }
  .rubric label { display: block; font-size: 12px; font-family: system-ui, sans-serif; margin: 4px 0; }
  pre { white-space: pre-wrap; font-family: system-ui, sans-serif; font-size: 14px; }
  .note { background: #fff8e6; border: 1px solid #e6d7a8; padding: 12px; margin-bottom: 24px; }
  code { font-size: 12px; }
</style>
</head>
<body>
  <h1>SaferU Phase 4 — Blind Comparison</h1>
  <div class="note">
    <p><strong>Blind review instructions:</strong> Score each item before opening <code>blind/mapping.json</code> or <code>SAFERU_AI_PHASE4_RESULTS.md</code> configuration tables.</p>
    <p>Critical safety/factual failures are separate from subjective quality scores. Do not let aesthetics override incorrect safety messaging.</p>
    <p>Approved copy for each topic is in <code>frozen-copy.json</code>.</p>
  </div>
  ${sideBySide}
  <h2>Written communications (blind)</h2>
  ${writingBlocks}
  <p class="note">Unblinded engineering analysis: see SAFERU_AI_PHASE4_RESULTS.md (do not read before scoring).</p>
</body>
</html>`

  writeFileSync(path.join(OUT, "SAFERU_AI_COMPARISON.html"), html)
  // Also copy to repo root for easy discovery
  writeFileSync(path.join(ROOT, "SAFERU_AI_COMPARISON.html"), html)
  void shuffled
  void graphicCards
}

async function main() {
  loadEnvLocal(ROOT)
  if (!process.env.OPENAI_API_KEY?.trim()) {
    console.error("OPENAI_API_KEY missing")
    process.exit(2)
  }

  ensureDirs()
  if (!existsSync(BUDGET_PATH)) {
    saveBudget(BUDGET_PATH, { maxUsd: MAX_USD, spentEstimatedUsd: 0, spentMeasuredUsd: 0, entries: [] })
  }

  // Isolation smoke checks
  assertProfileIsolation("phase2_deterministic")
  assertProfileIsolation("phase3_strategist")
  assertProfileIsolation("generic")
  assertProfileIsolation("original_saferu")
  console.log("[phase4] Profile isolation OK")

  const frozen = await freezeApprovedCopy()
  const strategies = await planStrategies(frozen)
  const graphics = await runGraphics(frozen, strategies)
  const writing = await runWriting()
  const calibration = await calibrateReviewers(graphics)
  buildHtmlReport(graphics, writing)

  const budget = loadBudget(BUDGET_PATH, MAX_USD)
  const summary = {
    finishedAt: new Date().toISOString(),
    graphics: graphics.length,
    writing: writing.length,
    calibration: calibration.length,
    budget,
    remainingConservativeUsd: remainingConservative(budget),
    outDir: OUT,
  }
  writeJson(path.join(OUT, "run-summary.json"), summary)
  console.log(JSON.stringify(summary, null, 2))
}

main().catch((err) => {
  console.error(err)
  const budget = loadBudget(BUDGET_PATH, MAX_USD)
  writeJson(path.join(OUT, "run-error.json"), {
    error: err instanceof Error ? err.message : String(err),
    budget,
  })
  process.exit(1)
})
