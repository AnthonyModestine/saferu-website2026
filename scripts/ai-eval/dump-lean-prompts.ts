/**
 * Dump lean effective prompts + character counts — no API calls.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { applyExperimentProfile } from "../../lib/ai-config/experiment-profiles"
import { buildImagePrompt, buildResearchPrompt } from "../../lib/graphic-studio/prompts"
import type { CreativeStrategy } from "../../lib/ai-intelligence/creative-strategy"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.join(__dirname, "results", "final-lean-prompts")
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

const holiday = frozen.find((f) => f.topicId === "holiday-scam") || frozen[0]
const child = frozen.find((f) => f.topicId === "child-passenger") || frozen[1]

function stripTokens(raw: CreativeStrategy & { tokensUsed?: number }): CreativeStrategy {
  const { tokensUsed: _t, ...strategy } = raw
  return strategy
}

// Legacy research (strategist) for before count
delete process.env.SAFERU_AI_LEAN_PROMPTS
delete process.env.SAFERU_AI_PROMPT_MODE
const legacyResearch = buildResearchPrompt({
  category: "Other / Custom",
  topic: holiday.topic,
  audience: holiday.audience,
  style: holiday.style,
  visualNotes: "",
  includeCreativeStrategist: true,
})
writeFileSync(path.join(OUT, "BEFORE_research_strategist.txt"), legacyResearch)

applyExperimentProfile("lean_research_only")
const leanResearch = buildResearchPrompt({
  category: "Other / Custom",
  topic: holiday.topic,
  audience: holiday.audience,
  style: holiday.style,
  visualNotes: "",
  includeCreativeStrategist: true,
})
writeFileSync(path.join(OUT, "AFTER_lean_research.txt"), leanResearch)

applyExperimentProfile("lean_autonomy")
const variantA = buildImagePrompt({
  approvedHeadline: holiday.headline,
  approvedMessage: holiday.message,
  messageFormat: holiday.messageFormat,
  visualConcept: holiday.visualConcept,
  importantVisualDetails: holiday.importantVisualDetails,
  visualNotes: "",
  style: holiday.style,
  hasLogoReference: true,
  creativeStrategy: stripTokens(strategies[holiday.topicId]),
})
writeFileSync(path.join(OUT, "AFTER_lean_variantA_autonomy__holiday.txt"), variantA)

applyExperimentProfile("lean_creative_direction")
const variantB = buildImagePrompt({
  approvedHeadline: holiday.headline,
  approvedMessage: holiday.message,
  messageFormat: holiday.messageFormat,
  visualConcept: holiday.visualConcept,
  importantVisualDetails: holiday.importantVisualDetails,
  visualNotes: "",
  style: holiday.style,
  hasLogoReference: true,
  creativeStrategy: stripTokens(strategies[holiday.topicId]),
})
writeFileSync(path.join(OUT, "AFTER_lean_variantB_creative__holiday.txt"), variantB)

applyExperimentProfile("lean_autonomy")
const childA = buildImagePrompt({
  approvedHeadline: child.headline,
  approvedMessage: child.message,
  messageFormat: child.messageFormat,
  visualConcept: child.visualConcept,
  importantVisualDetails: child.importantVisualDetails,
  visualNotes: "",
  style: child.style,
  hasLogoReference: true,
  creativeStrategy: strategies[child.topicId]
    ? stripTokens(strategies[child.topicId])
    : null,
})
writeFileSync(path.join(OUT, "AFTER_lean_variantA_autonomy__child.txt"), childA)

applyExperimentProfile("lean_creative_direction")
const childB = buildImagePrompt({
  approvedHeadline: child.headline,
  approvedMessage: child.message,
  messageFormat: child.messageFormat,
  visualConcept: child.visualConcept,
  importantVisualDetails: child.importantVisualDetails,
  visualNotes: "",
  style: child.style,
  hasLogoReference: true,
  creativeStrategy: strategies[child.topicId]
    ? stripTokens(strategies[child.topicId])
    : null,
})
writeFileSync(path.join(OUT, "AFTER_lean_variantB_creative__child.txt"), childB)

const counts = {
  beforeResearchChars: legacyResearch.length,
  afterLeanResearchChars: leanResearch.length,
  leanVariantA_holidayChars: variantA.length,
  leanVariantB_holidayChars: variantB.length,
  leanVariantA_childChars: childA.length,
  leanVariantB_childChars: childB.length,
  phase4GenericHolidayApprox: 650,
  note: "Generic Phase 4 winners were ~500–900 chars; lean targets that band.",
}

writeFileSync(path.join(OUT, "character-counts.json"), JSON.stringify(counts, null, 2))
console.log(JSON.stringify(counts, null, 2))
