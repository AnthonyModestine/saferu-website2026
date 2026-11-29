/**
 * Dump full effective prompts for audit — no API calls.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { buildOptimizedImagePrompt, buildResearchPrompt } from "../../lib/graphic-studio/prompts"
import { creativeStrategyToImageBlock } from "../../lib/ai-intelligence/creative-strategy"
import type { CreativeStrategy } from "../../lib/ai-intelligence/creative-strategy"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.join(__dirname, "results", "phase6-prompt-audit")
mkdirSync(OUT, { recursive: true })

const frozen = JSON.parse(
  readFileSync(path.join(__dirname, "results/phase4/frozen-copy.json"), "utf8")
) as Array<{
  topicId: string
  topic: string
  style: string
  audience: string
  headline: string
  message: string
  messageFormat: string
  visualConcept: string
  importantVisualDetails: string[]
}>

const strategies = JSON.parse(
  readFileSync(path.join(__dirname, "results/phase4/creative-strategies.json"), "utf8")
) as Record<string, CreativeStrategy & { tokensUsed?: number }>

for (const f of frozen) {
  const researchTopic = buildResearchPrompt({
    category: "Other / Custom",
    topic: f.topic,
    audience: f.audience,
    style: f.style,
    visualNotes: "",
    includeCreativeStrategist: true,
  })
  writeFileSync(path.join(OUT, `${f.topicId}__RESEARCH_PROMPT_FULL.txt`), researchTopic)
}

const research = buildResearchPrompt({
  category: "Other / Custom",
  topic: frozen[0].topic,
  audience: frozen[0].audience,
  style: frozen[0].style,
  visualNotes: "",
  includeCreativeStrategist: true,
})
writeFileSync(path.join(OUT, "RESEARCH_PROMPT_FULL.txt"), research)

for (const f of frozen) {
  const raw = strategies[f.topicId]
  const { tokensUsed: _t, ...strategy } = raw as CreativeStrategy & { tokensUsed?: number }
  const prompt = buildOptimizedImagePrompt({
    approvedHeadline: f.headline,
    approvedMessage: f.message,
    messageFormat: f.messageFormat,
    visualConcept: strategy.primaryVisualConcept,
    importantVisualDetails: f.importantVisualDetails,
    visualNotes: "",
    style: f.style,
    hasLogoReference: false,
    topic: f.topic,
    audience: f.audience,
    creativeStrategy: strategy,
  })
  writeFileSync(path.join(OUT, `${f.topicId}__saferu_strategist_NOW.txt`), prompt)
  writeFileSync(
    path.join(OUT, `${f.topicId}__direction_block_ONLY.txt`),
    creativeStrategyToImageBlock(strategy)
  )
}

console.log(
  JSON.stringify(
    {
      out: OUT,
      researchChars: research.length,
      files: frozen.map((f) => f.topicId),
    },
    null,
    2
  )
)
