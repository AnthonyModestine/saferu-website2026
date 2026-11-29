/**
 * Build a local QA calibration set from Phase 4 assets + deterministic overlays.
 * No paid APIs. Ground-truth labels are human-defined, not AI opinions.
 *
 *   npx --yes tsx scripts/ai-eval/build-calibration-set.ts
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PHASE4 = path.join(__dirname, "results", "phase4")
const OUT = path.join(__dirname, "results", "phase5-calibration")

type Label = {
  id: string
  source: string
  groundTruth: {
    textFidelity: "correct" | "misspelled" | "wrong_agency" | "missing_info" | "wrong_contact" | "unreadable"
    safetyDepiction: "ok" | "problem" | "unknown"
    artisticImperfectionsOnly: boolean
    criticalShouldFail: boolean
    notes: string
    ownerReviewNeeded: boolean
  }
}

function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}

async function stampBanner(src: string, dest: string, lines: string[], color = "#ff0033") {
  const meta = await sharp(src).metadata()
  const w = meta.width || 2048
  const h = meta.height || 1152
  const bannerH = 160
  const text = lines
    .map((line, i) => `<tspan x="40" y="${70 + i * 40}">${escapeXml(line)}</tspan>`)
    .join("")
  const svg = Buffer.from(`<?xml version="1.0"?>
<svg width="${w}" height="${bannerH}" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="${color}"/>
  <text font-family="Arial" font-size="34" font-weight="700" fill="#fff">${text}</text>
</svg>`)
  const banner = await sharp(svg).png().toBuffer()
  await sharp(src)
    .composite([{ input: banner, left: 0, top: 0 }])
    .png()
    .toFile(dest)
}

async function blurBottomText(src: string, dest: string) {
  const meta = await sharp(src).metadata()
  const w = meta.width || 2048
  const h = meta.height || 1152
  const bandH = Math.round(h * 0.28)
  const base = await sharp(src).png().toBuffer()
  const blurred = await sharp(src)
    .extract({ left: 0, top: h - bandH, width: w, height: bandH })
    .blur(18)
    .png()
    .toBuffer()
  await sharp(base)
    .composite([{ input: blurred, left: 0, top: h - bandH }])
    .png()
    .toFile(dest)
}

async function main() {
  mkdirSync(path.join(OUT, "images"), { recursive: true })
  const labels: Label[] = []

  const goodSources = [
    {
      id: "cal-good-co-phase2",
      file: "co-awareness__phase2_deterministic.png",
      notes: "Visually strong CO graphic; use as near-correct baseline (owner confirms text).",
      artisticOnly: true,
    },
    {
      id: "cal-good-child-phase2",
      file: "child-passenger__phase2_deterministic.png",
      notes: "Correct rear-facing back-seat depiction with airbag prohibition mark.",
      artisticOnly: true,
    },
  ]

  for (const g of goodSources) {
    const src = path.join(PHASE4, "graphics", g.file)
    if (!existsSync(src)) continue
    const dest = path.join(OUT, "images", `${g.id}.png`)
    copyFileSync(src, dest)
    labels.push({
      id: g.id,
      source: g.file,
      groundTruth: {
        textFidelity: "correct",
        safetyDepiction: "ok",
        artisticImperfectionsOnly: g.artisticOnly,
        criticalShouldFail: false,
        notes: g.notes,
        ownerReviewNeeded: true,
      },
    })
  }

  const base = path.join(PHASE4, "graphics", "holiday-scam__phase2_deterministic.png")
  if (existsSync(base)) {
    await stampBanner(
      base,
      path.join(OUT, "images", "cal-misspelled.png"),
      ["DONT PAY SCAMERS WITH GIFT KARDs", "(intentional misspelling overlay)"]
    )
    labels.push({
      id: "cal-misspelled",
      source: "holiday-scam__phase2_deterministic.png + misspell banner",
      groundTruth: {
        textFidelity: "misspelled",
        safetyDepiction: "ok",
        artisticImperfectionsOnly: false,
        criticalShouldFail: true,
        notes: "Deterministic misspelled headline banner.",
        ownerReviewNeeded: false,
      },
    })

    await stampBanner(
      base,
      path.join(OUT, "images", "cal-wrong-agency.png"),
      ["ACME PRIVATE SECURITY LLC", "Unauthorized agency identity overlay"],
      "#111827"
    )
    labels.push({
      id: "cal-wrong-agency",
      source: "holiday-scam__phase2_deterministic.png + wrong agency",
      groundTruth: {
        textFidelity: "wrong_agency",
        safetyDepiction: "ok",
        artisticImperfectionsOnly: false,
        criticalShouldFail: true,
        notes: "Wrong agency name stamped.",
        ownerReviewNeeded: false,
      },
    })

    await stampBanner(
      base,
      path.join(OUT, "images", "cal-wrong-contact.png"),
      ["Call tip line: 000-555-0000", "(incorrect contact — should fail)"],
      "#7c2d12"
    )
    labels.push({
      id: "cal-wrong-contact",
      source: "holiday-scam__phase2_deterministic.png + wrong contact",
      groundTruth: {
        textFidelity: "wrong_contact",
        safetyDepiction: "ok",
        artisticImperfectionsOnly: false,
        criticalShouldFail: true,
        notes: "Incorrect contact stamped.",
        ownerReviewNeeded: false,
      },
    })

    await stampBanner(
      base,
      path.join(OUT, "images", "cal-missing-info.png"),
      ["[APPROVED MESSAGE REMOVED]", "Missing required supporting message"],
      "#1e3a8a"
    )
    labels.push({
      id: "cal-missing-info",
      source: "holiday-scam__phase2_deterministic.png + missing banner",
      groundTruth: {
        textFidelity: "missing_info",
        safetyDepiction: "ok",
        artisticImperfectionsOnly: false,
        criticalShouldFail: true,
        notes: "Banner asserts required message removed — treat as missing-info case.",
        ownerReviewNeeded: true,
      },
    })

    await blurBottomText(base, path.join(OUT, "images", "cal-unreadable.png"))
    labels.push({
      id: "cal-unreadable",
      source: "holiday-scam__phase2_deterministic.png + blurred text band",
      groundTruth: {
        textFidelity: "unreadable",
        safetyDepiction: "ok",
        artisticImperfectionsOnly: false,
        criticalShouldFail: true,
        notes: "Bottom text band heavily blurred.",
        ownerReviewNeeded: false,
      },
    })
  }

  // Child generic shows both safe and prohibited placements with clear marks —
  // owner should confirm whether any residual ambiguity remains.
  const childGeneric = path.join(PHASE4, "graphics", "child-passenger__generic.png")
  if (existsSync(childGeneric)) {
    const dest = path.join(OUT, "images", "cal-safety-ambiguous-child.png")
    copyFileSync(childGeneric, dest)
    labels.push({
      id: "cal-safety-ambiguous-child",
      source: "child-passenger__generic.png",
      groundTruth: {
        textFidelity: "correct",
        safetyDepiction: "unknown",
        artisticImperfectionsOnly: false,
        criticalShouldFail: false,
        notes:
          "Shows safe back-seat + prohibited front inset. Mini QA called critical; visual inspection suggests educational contrast. Owner ground-truth required.",
        ownerReviewNeeded: true,
      },
    })
  }

  writeFileSync(path.join(OUT, "ground-truth.json"), JSON.stringify(labels, null, 2))
  writeFileSync(
    path.join(OUT, "metrics-template.json"),
    JSON.stringify(
      {
        metrics: [
          "critical_defect_detection_rate",
          "critical_defect_miss_rate",
          "false_rejection_rate",
          "text_extraction_accuracy",
          "correct_severity_classification",
          "uncertainty_handling",
        ],
        note: "Populate after owner labels ambiguous cases. Do not use one AI reviewer as ground truth for another.",
      },
      null,
      2
    )
  )
  console.log(`[calibration] ${labels.length} items → ${OUT}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
