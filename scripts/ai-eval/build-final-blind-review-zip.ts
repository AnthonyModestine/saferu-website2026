/**
 * Build SAFERU_FINAL_BLIND_REVIEW.zip + separate answer key.
 * No config labels, model names, or AI QA scores inside the ZIP.
 *
 *   npx --yes tsx scripts/ai-eval/build-final-blind-review-zip.ts
 */
import { createHash } from "node:crypto"
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { execFileSync } from "node:child_process"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "../..")
const FINAL = path.join(__dirname, "results", "final")
const STAGING = path.join(__dirname, "results", "final-blind-staging")
const ZIP_PATH = path.join(ROOT, "SAFERU_FINAL_BLIND_REVIEW.zip")
const ANSWER_KEY = path.join(ROOT, "SAFERU_FINAL_ANSWER_KEY.json")

function stableBlindId(seed: string): string {
  return `g-${createHash("sha1").update(seed).digest("hex").slice(0, 8)}`
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

function main() {
  if (!existsSync(FINAL)) throw new Error("Final results missing — run run-final-benchmark.ts first")
  if (existsSync(STAGING)) rmSync(STAGING, { recursive: true, force: true })
  mkdirSync(path.join(STAGING, "graphics"), { recursive: true })
  mkdirSync(path.join(STAGING, "approved"), { recursive: true })
  mkdirSync(path.join(STAGING, "research"), { recursive: true })

  const frozen = JSON.parse(readFileSync(path.join(FINAL, "frozen-copy.json"), "utf8")) as Array<{
    topicId: string
    topic: string
    headline: string
    message: string
    challenge: string
  }>
  const results = JSON.parse(
    readFileSync(path.join(FINAL, "graphic-results.json"), "utf8")
  ) as Array<{
    topicId: string
    variant: string
    imagePath: string
    generationOk: boolean
    blindId: string
  }>

  const answerKey: {
    graphics: Array<{ blindId: string; topicId: string; variant: string; file: string }>
    failedExperiments: Array<{ kind: string; id: string; detail: string }>
    researchSamples: string[]
  } = { graphics: [], failedExperiments: [], researchSamples: [] }

  const successful = results.filter((r) => r.generationOk && r.imagePath.endsWith(".png"))
  const ordered = shuffle(successful)

  for (const row of ordered) {
    const file = path.basename(row.imagePath)
    const blindId = stableBlindId(`final:${file}`)
    const dest = `${blindId}.png`
    copyFileSync(row.imagePath, path.join(STAGING, "graphics", dest))
    answerKey.graphics.push({ blindId, topicId: row.topicId, variant: row.variant, file })
    const topic = frozen.find((t) => t.topicId === row.topicId)
    if (topic) {
      writeFileSync(
        path.join(STAGING, "approved", `${blindId}.json`),
        JSON.stringify(
          {
            kind: "graphic",
            topicRequest: topic.topic,
            approvedHeadline: topic.headline,
            approvedMessage: topic.message,
            challenge: topic.challenge,
          },
          null,
          2
        )
      )
    }
  }

  for (const file of readdirSync(path.join(FINAL, "graphics"))) {
    if (!file.endsWith(".FAILED.json")) continue
    const raw = JSON.parse(readFileSync(path.join(FINAL, "graphics", file), "utf8"))
    answerKey.failedExperiments.push({
      kind: "graphic",
      id: file,
      detail: raw.error || "generation failed",
    })
  }

  // Research/caption samples if present (neutral — no config labels)
  const researchDir = path.join(FINAL, "research")
  if (existsSync(researchDir)) {
    for (const file of readdirSync(researchDir)) {
      if (!file.endsWith(".json") || file === "STATUS.json" || file === "comparison.json") continue
      const raw = JSON.parse(readFileSync(path.join(researchDir, file), "utf8")) as Record<
        string,
        unknown
      >
      if (!raw.headline || !raw.message) continue
      const sampleId = stableBlindId(`research:${file}`).replace(/^g-/, "r-")
      const sample = {
        topicRequest:
          frozen.find((t) => file.startsWith(t.topicId))?.topic || "public safety topic",
        headline: raw.headline,
        message: raw.message,
        socialCaption: raw.social_caption || "",
        visualConcept: raw.visual_concept || "",
      }
      writeFileSync(path.join(STAGING, "research", `${sampleId}.json`), JSON.stringify(sample, null, 2))
      answerKey.researchSamples.push(`${sampleId} ← ${file}`)
    }
  }

  const scorecard = `# SaferU Final Blind Review — Scorecard

Rate each graphic independently. Do not infer which system produced it.

## Per graphic (use the approved copy JSON with matching id)

| Blind ID | Design quality (1–10) | Communication effectiveness (1–10) | Immediate comprehension (1–10) | Typography (1–10) | Creative originality (1–10) | Safety accuracy (pass / fail / needs review) | Text fidelity (pass / fail) | Notes |
|---|---|---|---|---|---|---|---|---|
${ordered
  .map((r) => {
    const id = stableBlindId(`final:${path.basename(r.imagePath)}`)
    return `| ${id} |  |  |  |  |  |  |  |  |`
  })
  .join("\n")}

## Rules
- Keep critical factual/safety failures separate from subjective design scores.
- Child passenger technical depictions: mark "needs review" if seat/airbag placement looks uncertain.
- Do not score configuration labels — none are provided.
`

  writeFileSync(path.join(STAGING, "SCORECARD.md"), scorecard)
  writeFileSync(
    path.join(STAGING, "README.md"),
    `# SaferU Final Blind Review

Contents:
- graphics/ — full-resolution PNGs with neutral IDs
- approved/ — original customer topic + approved headline/message for each graphic
- research/ — research/caption samples if generated (may be empty)
- SCORECARD.md — evaluation sheet

Do not include model or configuration labels in your scores.
`
  )

  writeFileSync(ANSWER_KEY, JSON.stringify(answerKey, null, 2))

  if (existsSync(ZIP_PATH)) rmSync(ZIP_PATH)
  execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      `Compress-Archive -Path "${STAGING}\\*" -DestinationPath "${ZIP_PATH}" -Force`,
    ],
    { stdio: "inherit" }
  )

  console.log(JSON.stringify({ zip: ZIP_PATH, answerKey: ANSWER_KEY, graphics: answerKey.graphics.length }, null, 2))
}

main()
