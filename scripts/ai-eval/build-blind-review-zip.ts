/**
 * Build portable blind review ZIP + separate answer key.
 * No model names, config labels, or AI QA scores inside the ZIP.
 *
 *   npx --yes tsx scripts/ai-eval/build-blind-review-zip.ts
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
const PHASE4 = path.join(__dirname, "results", "phase4")
const STAGING = path.join(__dirname, "results", "phase5-blind-staging")
const ZIP_PATH = path.join(ROOT, "SAFERU_PHASE4_BLIND_REVIEW.zip")
const ANSWER_KEY = path.join(ROOT, "SAFERU_PHASE4_ANSWER_KEY.json")

function stableBlindId(seed: string, prefix: string): string {
  return `${prefix}-${createHash("sha1").update(seed).digest("hex").slice(0, 8)}`
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}

function main() {
  if (existsSync(STAGING)) rmSync(STAGING, { recursive: true, force: true })
  mkdirSync(path.join(STAGING, "graphics"), { recursive: true })
  mkdirSync(path.join(STAGING, "writing"), { recursive: true })
  mkdirSync(path.join(STAGING, "approved"), { recursive: true })

  const frozen = JSON.parse(readFileSync(path.join(PHASE4, "frozen-copy.json"), "utf8")) as Array<{
    topicId: string
    topic: string
    headline: string
    message: string
    challenge: string
  }>
  const writingFixture = JSON.parse(
    readFileSync(path.join(__dirname, "fixtures/phase4-writing.json"), "utf8")
  ).cases as Array<Record<string, unknown>>

  const answerKey: {
    graphics: Array<{ blindId: string; topicId: string; variant: string; file: string }>
    writing: Array<{ blindId: string; caseId: string; variant: string; file: string }>
    failedExperiments: Array<{ kind: string; id: string; detail: string }>
  } = { graphics: [], writing: [], failedExperiments: [] }

  // Graphics — successful PNGs only
  const graphicFiles = readdirSync(path.join(PHASE4, "graphics")).filter((f) => f.endsWith(".png"))
  for (const file of graphicFiles) {
    const m = file.match(/^(.+)__(.+)\.png$/)
    if (!m) continue
    const topicId = m[1]
    const variant = m[2]
    const blindId = stableBlindId(`graphic:${file}`, "g")
    const dest = `${blindId}.png`
    copyFileSync(path.join(PHASE4, "graphics", file), path.join(STAGING, "graphics", dest))
    answerKey.graphics.push({ blindId, topicId, variant, file })
    const topic = frozen.find((t) => t.topicId === topicId)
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

  // Failed graphic experiments (answer key only — not in blind pack images)
  for (const file of readdirSync(path.join(PHASE4, "graphics"))) {
    if (!file.endsWith(".FAILED.json")) continue
    const raw = JSON.parse(readFileSync(path.join(PHASE4, "graphics", file), "utf8"))
    answerKey.failedExperiments.push({
      kind: "graphic",
      id: file,
      detail: raw.error || "generation failed",
    })
  }

  // Writing — successful only
  for (const file of readdirSync(path.join(PHASE4, "writing"))) {
    if (!file.endsWith(".txt")) continue
    const text = readFileSync(path.join(PHASE4, "writing", file), "utf8")
    if (text.startsWith("[FAILED]")) {
      answerKey.failedExperiments.push({
        kind: "writing",
        id: file,
        detail: text.slice(0, 200),
      })
      continue
    }
    const [caseId, variantWithExt] = file.split("__")
    const variant = variantWithExt.replace(/\.txt$/, "")
    const blindId = stableBlindId(`writing:${file}`, "w")
    writeFileSync(path.join(STAGING, "writing", `${blindId}.txt`), text)
    answerKey.writing.push({ blindId, caseId, variant, file })
    const facts = writingFixture.find((c) => c.id === caseId)
    if (facts) {
      writeFileSync(
        path.join(STAGING, "approved", `${blindId}.json`),
        JSON.stringify(
          {
            kind: "writing",
            label: facts.label,
            agencyName: facts.agencyName,
            city: facts.city,
            state: facts.state,
            sourceFacts: facts.incidentSummary,
            tipLine: facts.tipLine || null,
          },
          null,
          2
        )
      )
    }
  }

  // Portable HTML with relative paths only — no configs / model / QA scores
  const graphicCards = answerKey.graphics
    .slice()
    .sort((a, b) => a.blindId.localeCompare(b.blindId))
    .map((g) => {
      const approved = existsSync(path.join(STAGING, "approved", `${g.blindId}.json`))
        ? JSON.parse(readFileSync(path.join(STAGING, "approved", `${g.blindId}.json`), "utf8"))
        : null
      return `<section class="card" id="${g.blindId}">
  <h2>${g.blindId}</h2>
  <img src="graphics/${g.blindId}.png" alt="${g.blindId}" />
  <div class="approved">
    <h3>Approved source</h3>
    <p><strong>Request:</strong> ${escapeHtml(approved?.topicRequest || "")}</p>
    <p><strong>Headline:</strong> ${escapeHtml(approved?.approvedHeadline || "")}</p>
    <p><strong>Message:</strong> ${escapeHtml(approved?.approvedMessage || "")}</p>
  </div>
  <div class="scorecard">
    <h3>Professional quality scorecard (1–5)</h3>
    <label>Creative concept <input type="number" min="1" max="5"></label>
    <label>Originality <input type="number" min="1" max="5"></label>
    <label>Visual storytelling <input type="number" min="1" max="5"></label>
    <label>Composition <input type="number" min="1" max="5"></label>
    <label>Typography <input type="number" min="1" max="5"></label>
    <label>Professional design quality <input type="number" min="1" max="5"></label>
    <label>Immediate comprehension <input type="number" min="1" max="5"></label>
    <label>Mobile readability <input type="number" min="1" max="5"></label>
    <label>Safety accuracy <input type="number" min="1" max="5"></label>
    <label>Branding integrity <input type="number" min="1" max="5"></label>
    <label>Publication readiness <input type="number" min="1" max="5"></label>
    <label>Critical safety/factual failure?
      <select><option value="no">no</option><option value="yes">yes</option></select>
    </label>
    <label>Notes <textarea rows="2"></textarea></label>
  </div>
</section>`
    })
    .join("\n")

  const writingCards = answerKey.writing
    .slice()
    .sort((a, b) => a.blindId.localeCompare(b.blindId))
    .map((w) => {
      const text = readFileSync(path.join(STAGING, "writing", `${w.blindId}.txt`), "utf8")
      const approved = existsSync(path.join(STAGING, "approved", `${w.blindId}.json`))
        ? JSON.parse(readFileSync(path.join(STAGING, "approved", `${w.blindId}.json`), "utf8"))
        : null
      return `<section class="card" id="${w.blindId}">
  <h2>${w.blindId}</h2>
  <div class="approved">
    <h3>Approved source facts</h3>
    <p><strong>${escapeHtml(String(approved?.label || ""))}</strong> — ${escapeHtml(String(approved?.agencyName || ""))}</p>
    <pre>${escapeHtml(String(approved?.sourceFacts || ""))}</pre>
  </div>
  <pre class="sample">${escapeHtml(text)}</pre>
  <div class="scorecard">
    <h3>Writing scorecard (1–5)</h3>
    <label>Professional judgment <input type="number" min="1" max="5"></label>
    <label>Natural language <input type="number" min="1" max="5"></label>
    <label>Clarity <input type="number" min="1" max="5"></label>
    <label>Factual accuracy <input type="number" min="1" max="5"></label>
    <label>Appropriate tone / agency voice <input type="number" min="1" max="5"></label>
    <label>Communication effectiveness <input type="number" min="1" max="5"></label>
    <label>Editing effort (5 = ready) <input type="number" min="1" max="5"></label>
    <label>Publication readiness <input type="number" min="1" max="5"></label>
    <label>Critical factual failure?
      <select><option value="no">no</option><option value="yes">yes</option></select>
    </label>
    <label>Notes <textarea rows="2"></textarea></label>
  </div>
</section>`
    })
    .join("\n")

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"/>
<title>SaferU Phase 4 Blind Review</title>
<style>
body{font-family:Georgia,serif;margin:24px;background:#f7f5f0;color:#1a1a1a;max-width:1100px}
h1,h2,h3{font-family:system-ui,sans-serif}
.card{background:#fff;border:1px solid #d8d2c6;padding:16px;margin:20px 0}
img{width:100%;height:auto;display:block;background:#ddd}
.scorecard label{display:block;font:13px system-ui,sans-serif;margin:6px 0}
.approved,.sample{font-size:14px}
pre{white-space:pre-wrap}
.note{background:#fff8e6;border:1px solid #e6d7a8;padding:12px}
</style></head><body>
<h1>SaferU Phase 4 — Blind Professional Review</h1>
<div class="note">
<p>Score each item before consulting any answer key. Critical safety/factual failures are separate from subjective quality.</p>
<p>This package intentionally omits model names, experimental configurations, and AI reviewer scores.</p>
</div>
<h2>Graphics</h2>
${graphicCards}
<h2>Written communications</h2>
${writingCards}
</body></html>`

  writeFileSync(path.join(STAGING, "SAFERU_AI_COMPARISON.html"), html)
  writeFileSync(
    path.join(STAGING, "README.txt"),
    `SaferU Phase 4 Blind Review Package

1. Open SAFERU_AI_COMPARISON.html in a browser (keep this folder intact so image paths resolve).
2. Score each graphic and writing sample using the scorecards.
3. Do not open SAFERU_PHASE4_ANSWER_KEY.json until scoring is complete.
4. Failed experiments are listed only in the answer key / technical diagnosis — not hidden from the overall benchmark narrative.
`
  )

  writeFileSync(ANSWER_KEY, JSON.stringify(answerKey, null, 2))

  // Create ZIP via PowerShell Compress-Archive for Windows portability
  if (existsSync(ZIP_PATH)) rmSync(ZIP_PATH, { force: true })
  execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      `Compress-Archive -Path '${STAGING}\\*' -DestinationPath '${ZIP_PATH}' -Force`,
    ],
    { stdio: "inherit" }
  )

  console.log(`[blind-zip] ${ZIP_PATH}`)
  console.log(`[answer-key] ${ANSWER_KEY} (outside zip)`)
  console.log(
    `[counts] graphics=${answerKey.graphics.length} writing=${answerKey.writing.length} failed=${answerKey.failedExperiments.length}`
  )
}

main()
