/**
 * Phase 5 hybrid design PoC — no paid APIs.
 * Uses existing Phase 4 artwork + Sharp SVG text overlay + optional logo composite.
 *
 *   npx --yes tsx --require ./scripts/ai-eval/shim-server-only.cjs scripts/ai-eval/hybrid-poc.ts
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"
import { selectGraphicExecutionStrategy } from "../../lib/graphic-studio/execution-strategy"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "../..")
const PHASE4 = path.join(__dirname, "results", "phase4")
const OUT = path.join(__dirname, "results", "phase5-hybrid-poc")

const GRAPHIC_W = 2048
const GRAPHIC_H = 1152

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

function wrapWords(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let cur = ""
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w
    if (next.length > maxChars && cur) {
      lines.push(cur)
      cur = w
    } else {
      cur = next
    }
  }
  if (cur) lines.push(cur)
  return lines
}

function buildTextPanelSvg(opts: {
  headline: string
  message: string
  width: number
  height: number
}): Buffer {
  const pad = 48
  const headlineLines = wrapWords(opts.headline, 28)
  const messageLines = wrapWords(opts.message, 52)
  let y = pad + 56
  const headlineTspans = headlineLines
    .map((line, i) => {
      const ty = y + i * 64
      return `<tspan x="${pad}" y="${ty}">${escapeXml(line)}</tspan>`
    })
    .join("")
  y += headlineLines.length * 64 + 28
  const messageTspans = messageLines
    .map((line, i) => {
      const ty = y + i * 42
      return `<tspan x="${pad}" y="${ty}">${escapeXml(line)}</tspan>`
    })
    .join("")

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${opts.width}" height="${opts.height}" xmlns="http://www.w3.org/2000/svg">
  <rect x="0" y="0" width="${opts.width}" height="${opts.height}" fill="rgba(10,18,32,0.78)"/>
  <text font-family="Arial, Helvetica, sans-serif" font-size="52" font-weight="700" fill="#ffffff">${headlineTspans}</text>
  <text font-family="Arial, Helvetica, sans-serif" font-size="30" font-weight="500" fill="#f2f5f8">${messageTspans}</text>
</svg>`
  return Buffer.from(svg)
}

async function hybridComposite(opts: {
  artworkPath: string
  headline: string
  message: string
  outPath: string
  logoPath?: string | null
}) {
  const art = await sharp(opts.artworkPath)
    .resize(GRAPHIC_W, GRAPHIC_H, { fit: "cover", position: "centre" })
    .png()
    .toBuffer()

  // Artwork-dominant: text panel on left third, intentional integration not a Canva stamp.
  const panelW = Math.round(GRAPHIC_W * 0.42)
  const panelH = GRAPHIC_H
  const panel = await sharp(buildTextPanelSvg({
    headline: opts.headline,
    message: opts.message,
    width: panelW,
    height: panelH,
  }))
    .png()
    .toBuffer()

  let composed = await sharp(art)
    .composite([{ input: panel, left: 0, top: 0 }])
    .png()
    .toBuffer()

  if (opts.logoPath && existsSync(opts.logoPath)) {
    const { compositeAgencyLogo } = await import("../../lib/graphic-studio/logo-composite")
    composed = await compositeAgencyLogo(composed, readFileSync(opts.logoPath))
  }

  writeFileSync(opts.outPath, composed)
}

async function main() {
  mkdirSync(OUT, { recursive: true })
  const frozen = JSON.parse(
    readFileSync(path.join(PHASE4, "frozen-copy.json"), "utf8")
  ) as Array<{
    topicId: string
    headline: string
    message: string
    challenge: string
  }>

  const decisions: unknown[] = []

  for (const topic of frozen) {
    const decision = selectGraphicExecutionStrategy({
      challenge: topic.challenge,
      headline: topic.headline,
      message: topic.message,
      technicalEquipmentCritical: topic.challenge === "accuracy_critical_equipment",
    })
    decisions.push({ topicId: topic.topicId, decision })

    // Prefer a clean Phase 4 PNG as artwork source (phase2 when available).
    const candidates = [
      `${topic.topicId}__phase2_deterministic.png`,
      `${topic.topicId}__original_saferu.png`,
      `${topic.topicId}__generic.png`,
      `${topic.topicId}__phase3_strategist.png`,
    ]
    const srcName = candidates.find((c) => existsSync(path.join(PHASE4, "graphics", c)))
    if (!srcName) {
      console.warn(`[hybrid-poc] No artwork for ${topic.topicId}`)
      continue
    }

    // For hybrid PoC: start from artwork that already has baked text — demonstrate
    // overlay capability. Production hybrid would request text-free artwork.
    const outPath = path.join(OUT, `${topic.topicId}__hybrid_text_panel.png`)
    await hybridComposite({
      artworkPath: path.join(PHASE4, "graphics", srcName),
      headline: decision.onGraphicText.headline,
      message: decision.onGraphicText.message || topic.message,
      outPath,
    })
    console.log(`[hybrid-poc] wrote ${outPath} mode=${decision.mode}`)
  }

  writeFileSync(path.join(OUT, "decisions.json"), JSON.stringify(decisions, null, 2))
  writeFileSync(
    path.join(OUT, "README.md"),
    `# Phase 5 Hybrid PoC

No paid API calls. Uses Sharp SVG text panels + existing \`compositeAgencyLogo\`.

Holiday greeting pipeline already uses Canvas text overlays over AI backgrounds
(\`lib/pio-holiday-graphic.ts\`). Safety Graphic Studio currently bakes text into
the image model output; this PoC shows deterministic text compositing is feasible
with existing Sharp dependencies only.

Production hybrid would generate **text-free** artwork, then composite exact approved
copy — these samples overlay panels on existing Phase 4 art for local inspection only.
`
  )
  console.log(`[hybrid-poc] done → ${OUT}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
