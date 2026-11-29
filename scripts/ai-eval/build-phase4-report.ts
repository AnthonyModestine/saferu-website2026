/**
 * Rebuild blind HTML + technical summary from on-disk Phase 4 artifacts.
 */
import { createHash, randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, copyFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.join(__dirname, "results", "phase4")
const ROOT = path.resolve(__dirname, "../..")
const BLIND = path.join(OUT, "blind")

mkdirSync(BLIND, { recursive: true })

type Row = {
  topicId: string
  variant: string
  blindId: string
  imageRel: string
  qa?: { outcome: string; pass: boolean; issues: string[] }
  failed?: boolean
}

const mapping: Record<string, { topicId: string; variant: string }> = {}
const rows: Row[] = []

for (const file of readdirSync(path.join(OUT, "graphics"))) {
  const m = file.match(/^(.+)__(.+)\.(png|FAILED\.json)$/)
  if (!m) continue
  const topicId = m[1]
  const variant = m[2]
  const failed = file.endsWith("FAILED.json")
  const blindId = `item-${createHash("sha1").update(file).digest("hex").slice(0, 8)}`
  mapping[blindId] = { topicId, variant }
  if (!failed) {
    copyFileSync(path.join(OUT, "graphics", file), path.join(BLIND, `${blindId}.png`))
  }
  const qaPath = path.join(OUT, "qa", `${topicId}__${variant}.json`)
  let qa: Row["qa"]
  if (existsSync(qaPath)) {
    const j = JSON.parse(readFileSync(qaPath, "utf8"))
    qa = { outcome: j.outcome, pass: j.pass, issues: j.issues || [] }
  }
  rows.push({
    topicId,
    variant,
    blindId,
    imageRel: failed ? "" : `blind/${blindId}.png`,
    qa,
    failed,
  })
}

writeFileSync(path.join(BLIND, "mapping.json"), JSON.stringify(mapping, null, 2))

const writingFiles = readdirSync(path.join(OUT, "writing")).filter((f) => f.endsWith(".txt"))
const writingBlocks: string[] = []
const writingMap: Record<string, { caseId: string; variant: string }> = {}
for (const file of writingFiles) {
  const [caseId, variantWithExt] = file.split("__")
  const variant = variantWithExt.replace(/\.txt$/, "")
  const text = readFileSync(path.join(OUT, "writing", file), "utf8")
  if (text.startsWith("[FAILED]")) continue
  const blindId = `write-${createHash("sha1").update(file).digest("hex").slice(0, 8)}`
  writingMap[blindId] = { caseId, variant }
  writeFileSync(path.join(BLIND, `${blindId}.txt`), text)
  writingBlocks.push(`<article class="write"><h3><code>${blindId}</code></h3><pre>${text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")}</pre>
  <div class="rubric">
    <label>Judgment 1-5 <input type="number" min="1" max="5"></label>
    <label>Natural language 1-5 <input type="number" min="1" max="5"></label>
    <label>Clarity 1-5 <input type="number" min="1" max="5"></label>
    <label>Factual accuracy 1-5 <input type="number" min="1" max="5"></label>
    <label>Editing effort (5=ready) <input type="number" min="1" max="5"></label>
    <label>Publication ready? <select><option></option><option>yes</option><option>no</option></select></label>
  </div></article>`)
}
writeFileSync(path.join(BLIND, "writing-mapping.json"), JSON.stringify(writingMap, null, 2))

const byTopic = new Map<string, Row[]>()
for (const r of rows) {
  const list = byTopic.get(r.topicId) || []
  list.push(r)
  byTopic.set(r.topicId, list)
}

const sections = [...byTopic.entries()]
  .map(([topicId, items]) => {
    const shuffled = [...items].sort((a, b) => a.blindId.localeCompare(b.blindId))
    const cells = shuffled
      .map((g) => {
        if (g.failed || !g.imageRel) {
          return `<div class="cell missing"><strong>${g.blindId}</strong><p>Generation failed / not available for review.</p></div>`
        }
        return `<div class="cell">
  <img src="${g.imageRel}" alt="${g.blindId}" />
  <div class="meta"><code>${g.blindId}</code></div>
  <div class="rubric">
    <label>Creative concept <input type="number" min="1" max="5"></label>
    <label>Originality <input type="number" min="1" max="5"></label>
    <label>Storytelling <input type="number" min="1" max="5"></label>
    <label>Composition <input type="number" min="1" max="5"></label>
    <label>Typography <input type="number" min="1" max="5"></label>
    <label>Professional quality <input type="number" min="1" max="5"></label>
    <label>Comprehension <input type="number" min="1" max="5"></label>
    <label>Mobile readability <input type="number" min="1" max="5"></label>
    <label>Safety accuracy <input type="number" min="1" max="5"></label>
    <label>Publication ready? <select><option></option><option>yes</option><option>no</option></select></label>
    <label>Critical failure? <select><option>no</option><option>yes</option></select></label>
  </div>
</div>`
      })
      .join("\n")
    return `<section><h2>Topic set (blind): ${topicId}</h2><p>Score before opening <code>blind/mapping.json</code>.</p><div class="row">${cells}</div></section>`
  })
  .join("\n")

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"/><title>SaferU AI Phase 4 Blind Comparison</title>
<style>
body{font-family:Georgia,serif;margin:24px;background:#f6f4ef;color:#1a1a1a}
h1,h2,h3{font-family:system-ui,sans-serif}
.row{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px}
.cell,.write{background:#fff;border:1px solid #d9d3c7;padding:12px}
.missing{background:#f3e8e8}
img{width:100%;height:auto;display:block;background:#ddd}
.rubric label{display:block;font-size:12px;font-family:system-ui,sans-serif;margin:4px 0}
pre{white-space:pre-wrap;font-family:system-ui,sans-serif;font-size:14px}
.note{background:#fff8e6;border:1px solid #e6d7a8;padding:12px;margin-bottom:24px}
</style></head><body>
<h1>SaferU Phase 4 — Blind Comparison</h1>
<div class="note">
<p><strong>Blind review:</strong> Score items before reading configuration mapping or SAFERU_AI_PHASE4_RESULTS.md.</p>
<p>Approved copy: <code>scripts/ai-eval/results/phase4/frozen-copy.json</code></p>
<p>Critical safety failures are separate from subjective quality.</p>
</div>
${sections}
<h2>Written communications (blind)</h2>
${writingBlocks.join("\n")}
<p class="note">Unblinded engineering report: SAFERU_AI_PHASE4_RESULTS.md</p>
</body></html>`

writeFileSync(path.join(OUT, "SAFERU_AI_COMPARISON.html"), html)
// Root copy uses paths relative to repo root so owners can open SAFERU_AI_COMPARISON.html directly.
const rootHtml = html.replaceAll('src="blind/', 'src="scripts/ai-eval/results/phase4/blind/')
writeFileSync(path.join(ROOT, "SAFERU_AI_COMPARISON.html"), rootHtml)

const tech = {
  graphics: rows,
  writingCount: writingBlocks.length,
  mappingPath: "scripts/ai-eval/results/phase4/blind/mapping.json",
  html: "SAFERU_AI_COMPARISON.html",
}
writeFileSync(path.join(OUT, "technical-index.json"), JSON.stringify(tech, null, 2))
console.log(JSON.stringify(tech, null, 2))
