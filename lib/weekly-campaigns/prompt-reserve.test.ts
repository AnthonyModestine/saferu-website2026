import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { buildImagePrompt } from "@/lib/graphic-studio/prompts"

describe("campaign brand corner reservation", () => {
  it("reserves bottom-left when logo is not attached", () => {
    const prev = process.env.SAFERU_AI_PROMPT_MODE
    process.env.SAFERU_AI_PROMPT_MODE = "original"
    try {
      const prompt = buildImagePrompt({
        approvedHeadline: "Watch Tree Lights",
        approvedMessage: "Turn lights off when you leave.",
        visualConcept: "Living room with Christmas tree",
        importantVisualDetails: [],
        visualNotes: "Holiday safety",
        style: "Let SaferU Decide",
        hasLogoReference: false,
        reserveBrandCorner: "bottom-left",
      })
      assert.match(prompt, /BOTTOM-LEFT/i)
      assert.match(prompt, /Do NOT draw any logo/i)
    } finally {
      if (prev === undefined) delete process.env.SAFERU_AI_PROMPT_MODE
      else process.env.SAFERU_AI_PROMPT_MODE = prev
    }
  })

  it("keeps customer default when reserveBrandCorner unset", () => {
    const prev = process.env.SAFERU_AI_PROMPT_MODE
    process.env.SAFERU_AI_PROMPT_MODE = "original"
    try {
      const prompt = buildImagePrompt({
        approvedHeadline: "Lock Your Doors",
        approvedMessage: "Check locks before bedtime.",
        visualConcept: "Front door at night",
        importantVisualDetails: [],
        visualNotes: "",
        style: "Let SaferU Decide",
        hasLogoReference: false,
      })
      assert.doesNotMatch(prompt, /programmatic logo/i)
      assert.match(prompt, /Do not invent a fake department badge/i)
    } finally {
      if (prev === undefined) delete process.env.SAFERU_AI_PROMPT_MODE
      else process.env.SAFERU_AI_PROMPT_MODE = prev
    }
  })
})
