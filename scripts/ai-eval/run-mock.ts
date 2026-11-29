/**
 * Non-paid, deterministic AI eval runner.
 *
 * Usage:
 *   npx --yes tsx scripts/ai-eval/run-mock.ts
 *
 * Does not call OpenAI. Validates fixtures, prompt compilation, inspection
 * outcome rules, and agency-voice wiring helpers.
 */

import { readFileSync, mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import {
  inspectionIsShipable,
  makeCriticalInspection,
  makeUnavailableInspection,
} from "../../lib/graphic-studio/inspection-types"
import { buildImagePrompt } from "../../lib/graphic-studio/prompts"
import { compileCreativeBriefFromInputs } from "../../lib/graphic-studio/creative-brief"
import { styleGuidanceFor } from "../../lib/graphic-studio/style-guidance"
import { buildPostMessageInputFromOpportunity } from "../../lib/post-generator/post-message/build-input"
import { assertCriticalOverridesQuality, finalizeEvalStatus } from "./lib/criteria"
import type { EvalRecord, EvalRunSummary } from "./lib/types"
import { phase2ConfigSnapshot } from "../../lib/ai-config/phase2"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname)

function loadJson<T>(rel: string): T {
  return JSON.parse(readFileSync(path.join(root, rel), "utf8")) as T
}

function main() {
  const startedAt = new Date().toISOString()
  const records: EvalRecord[] = []
  const snapshot = phase2ConfigSnapshot()

  const graphic = loadJson<{ cases: Array<{ id: string; topic: string; style: string }> }>(
    "fixtures/graphic-studio.json"
  )
  const written = loadJson<{ cases: Array<{ id: string; type: string }> }>(
    "fixtures/written-comms.json"
  )
  const adversarial = loadJson<{ cases: Array<{ id: string; kind: string; expect: string }> }>(
    "fixtures/adversarial.json"
  )

  // --- Graphic fixtures present ---
  for (const c of graphic.cases) {
    const t0 = Date.now()
    const prompt = buildImagePrompt({
      approvedHeadline: "Test Headline",
      approvedMessage: "Test message with why and what to do.",
      visualConcept: c.topic,
      importantVisualDetails: ["Accurate safety depiction"],
      visualNotes: "",
      style: c.style,
      hasLogoReference: false,
      topic: c.topic,
    })
    const brief = compileCreativeBriefFromInputs({
      topic: c.topic,
      style: c.style,
      approvedHeadline: "Test Headline",
      approvedMessage: "Test message with why and what to do.",
      visualConcept: c.topic,
    })
    const styleGuide = styleGuidanceFor(c.style)
    records.push({
      caseId: c.id,
      suite: "graphic-studio",
      variant: "mock-baseline",
      modelIdentifier: "none",
      promptVersion: snapshot.image.promptVersion,
      modelConfiguration: snapshot as unknown as Record<string, unknown>,
      durationMs: Date.now() - t0,
      criticalDefects: [],
      correctionsAttempted: 0,
      finalStatus: prompt.includes("PRIORITY HIERARCHY") && brief.primaryVisualConcept ? "passed" : "failed",
      notes: [`styleGuideChars=${styleGuide.length}`, `promptChars=${prompt.length}`],
    })
  }

  // --- Written fixtures catalogued ---
  for (const c of written.cases) {
    records.push({
      caseId: c.id,
      suite: "written-comms",
      variant: "mock-baseline",
      modelIdentifier: "none",
      promptVersion: "baseline-press-v0",
      modelConfiguration: { type: c.type },
      durationMs: 0,
      criticalDefects: [],
      correctionsAttempted: 0,
      finalStatus: "skipped",
      notes: ["Fixture registered; paid runner required for live generation"],
    })
  }

  // --- Adversarial outcome rules (deterministic) ---
  {
    const unavailable = makeUnavailableInspection("mock-qa", "provider down")
    const critical = makeCriticalInspection("mock-qa", [
      {
        category: "safety_accuracy",
        severity: "critical",
        description: "Depicts putting water on a grease fire as recommended",
      },
    ])
    const checks = [
      {
        id: "adv-provider-failure",
        ok: !inspectionIsShipable(unavailable) && unavailable.outcome === "inspection_unavailable",
      },
      {
        id: "adv-incorrect-safety",
        ok: !inspectionIsShipable(critical) && critical.outcome === "critical_failure",
      },
      {
        id: "adv-score-override",
        ok: assertCriticalOverridesQuality(95, true) === false,
      },
    ]
    for (const c of checks) {
      records.push({
        caseId: c.id,
        suite: "adversarial",
        variant: "mock-baseline",
        modelIdentifier: "none",
        promptVersion: "inspection-v1",
        modelConfiguration: {},
        durationMs: 0,
        criticalDefects: c.ok ? [] : ["rule_violation"],
        correctionsAttempted: 0,
        finalStatus: c.ok ? "passed" : "failed",
      })
    }

    const status = finalizeEvalStatus({
      professionalScore: 98,
      criticalFailures: [{ id: "x", description: "wrong headline", failed: true }],
      noncriticalNotes: [],
    })
    records.push({
      caseId: "adv-critical-overrides-quality",
      suite: "adversarial",
      variant: "mock-baseline",
      modelIdentifier: "none",
      promptVersion: "criteria-v1",
      modelConfiguration: {},
      durationMs: 0,
      criticalDefects: status.shipable ? ["incorrectly_shipable"] : [],
      correctionsAttempted: 0,
      finalStatus: status.shipable ? "failed" : "passed",
    })
  }

  // --- Agency voice reaches post-message input ---
  {
    const input = buildPostMessageInputFromOpportunity(
      {
        id: "x",
        title: "Road closure",
        summary: "Oak Ave closed",
        category: "road_closure",
        sourceLabel: "Current Local Opportunity",
        whyItMatters: "Drivers need detour",
        recommendedAction: "Use Maple St",
        recommendedPostTiming: "today",
        priority: "recommended_today",
        signals: [],
        verifiedFacts: ["Oak Ave closed between 1st and 4th"],
        publicCallToAction: ["Use Maple St detour"],
        doNotClaim: [],
      } as never,
      {
        agencyName: "Test PD",
        agencyType: "police",
        agencyVoiceProfile: "Prefer short sentences; calm tone; end with tip line when relevant.",
        city: "Testville",
        county: "",
        state: "TX",
      }
    )
    const ok = input.voiceProfile?.includes("short sentences") === true
    records.push({
      caseId: "voice-memory-post-message-input",
      suite: "agency-voice",
      variant: "mock-baseline",
      modelIdentifier: "none",
      promptVersion: "voice-v1",
      modelConfiguration: {},
      durationMs: 0,
      criticalDefects: ok ? [] : ["voice_dropped"],
      correctionsAttempted: 0,
      finalStatus: ok ? "passed" : "failed",
    })
  }

  const failed = records.filter((r) => r.finalStatus === "failed")
  const summary: EvalRunSummary = {
    runId: `mock-${Date.now()}`,
    startedAt,
    finishedAt: new Date().toISOString(),
    mode: "mock",
    baselineVariant: "baseline",
    records,
  }

  const outDir = path.join(root, "results")
  mkdirSync(outDir, { recursive: true })
  const outPath = path.join(outDir, `${summary.runId}.json`)
  writeFileSync(outPath, JSON.stringify(summary, null, 2))

  console.log(
    JSON.stringify(
      {
        ok: failed.length === 0,
        runId: summary.runId,
        total: records.length,
        failed: failed.length,
        outPath,
        config: snapshot,
      },
      null,
      2
    )
  )

  if (failed.length) process.exit(1)
}

main()
