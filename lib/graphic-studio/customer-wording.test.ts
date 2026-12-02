import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { editAsksForWording } from "./customer-wording"
import { buildResearchPrompt } from "./prompts"
import { buildLeanResearchPrompt } from "./lean-research-prompt"

describe("graphic studio wording requests", () => {
  it("treats a festive-words request as a copy edit", () => {
    assert.equal(
      editAsksForWording("make the words festive for the holiday season"),
      true
    )
    assert.equal(editAsksForWording("make the stove flame smaller"), false)
    assert.equal(editAsksForWording("make the background more festive"), false)
  })

  it("tells the message writer to follow wording notes", () => {
    const full = buildResearchPrompt({
      category: "Fire",
      topic: "Holiday cooking fire safety",
      audience: "General Community",
      style: "Let SaferU Decide",
      visualNotes: "make the words festive for the holiday season",
      includeCreativeStrategist: false,
    })
    const lean = buildLeanResearchPrompt({
      category: "Fire",
      topic: "Holiday cooking fire safety",
      audience: "General Community",
      style: "Let SaferU Decide",
      visualNotes: "make the words festive for the holiday season",
      includeCreativeStrategist: false,
    })
    for (const prompt of [full, lean]) {
      assert.match(prompt, /festive for the holiday season/i)
      assert.match(prompt, /headline and on-graphic message must follow/i)
    }
  })
})
