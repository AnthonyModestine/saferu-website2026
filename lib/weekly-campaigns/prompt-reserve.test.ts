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
      assert.match(prompt, /placed on top, unchanged/i)
      assert.match(prompt, /You must not paint it/i)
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

  it("places attached logo bottom-left when campaign logoCorner is set", () => {
    const prev = process.env.SAFERU_AI_PROMPT_MODE
    process.env.SAFERU_AI_PROMPT_MODE = "original"
    try {
      const prompt = buildImagePrompt({
        approvedHeadline: "Watch Tree Lights",
        approvedMessage: "Turn lights off when you leave.",
        visualConcept: "Living room with Christmas tree",
        importantVisualDetails: [],
        visualNotes: "Campaign branding",
        style: "Let SaferU Decide",
        hasLogoReference: true,
        logoCorner: "bottom-left",
        adaptLogoColor: true,
      })
      assert.match(prompt, /BOTTOM-LEFT/i)
      assert.match(prompt, /Preserve proportions/i)
      assert.match(prompt, /may be recolored/i)
    } finally {
      if (prev === undefined) delete process.env.SAFERU_AI_PROMPT_MODE
      else process.env.SAFERU_AI_PROMPT_MODE = prev
    }
  })

  it("gives Graphic Studio the logo file to place without redrawing it", () => {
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
        hasLogoReference: true,
      })
      assert.match(prompt, /REAL logo file/i)
      assert.match(prompt, /bottom-right/i)
      assert.match(prompt, /bottom-left/i)
      assert.match(prompt, /another open spot/i)
      assert.match(prompt, /THE LOGO IS UNTOUCHABLE/i)
      assert.match(prompt, /Do not edit, distort, redraw, recolor, stretch/i)
      assert.doesNotMatch(prompt, /pasted on afterward/i)
    } finally {
      if (prev === undefined) delete process.env.SAFERU_AI_PROMPT_MODE
      else process.env.SAFERU_AI_PROMPT_MODE = prev
    }
  })

  it("lets campaign logos change color without a white plate", () => {
    const prompt = buildImagePrompt({
      approvedHeadline: "Bring Packages Inside",
      approvedMessage: "Take deliveries in as soon as you can.",
      visualConcept: "A porch in the evening",
      importantVisualDetails: [],
      visualNotes: "",
      style: "Choose the strongest design for this lesson",
      hasLogoReference: true,
      logoCorner: "bottom-right",
      adaptLogoColor: true,
    })
    assert.match(prompt, /may be recolored/i)
    assert.match(prompt, /NEVER add a white box/i)
    assert.doesNotMatch(prompt, /redraw, recolor/)
  })

  it("lets campaign graphics choose their own wording layout", () => {
    const shared = {
      approvedHeadline: "Holiday cooking",
      approvedMessage: "Stay with the pan while the meal is on the stove.",
      visualConcept: "A holiday kitchen",
      importantVisualDetails: [],
      visualNotes: "Article: Holiday Cooking Fire Safety",
      style: "Choose the strongest design for this lesson",
      hasLogoReference: true,
    }
    const campaign = buildImagePrompt({ ...shared, glanceableCopy: true })
    const customer = buildImagePrompt(shared)
    assert.match(campaign, /couple of seconds/i)
    assert.match(campaign, /this article/i)
    assert.match(campaign, /elf getting pulled over/i)
    assert.match(campaign, /our area/i)
    assert.doesNotMatch(campaign, /1\.6×/)
    assert.match(customer, /1\.6×/)
    assert.match(customer, /ONE GRAPHIC = ONE LESSON/)
    assert.doesNotMatch(customer, /elf getting pulled over/i)
    assert.doesNotMatch(customer, /our area/i)
  })
})
