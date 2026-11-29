import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  acceptReviewedSpanish,
  preferSpanishTipTerminology,
  TRANSLATE_MAX_TOKENS,
} from "./pio-translate-ai"
import { TRANSLATE_SYSTEM_PROMPT } from "./pio-prompts"

describe("Spanish tip-line localization", () => {
  it("prompt forbids literal tip-line 'consejos' wording", () => {
    assert.match(TRANSLATE_SYSTEM_PROMPT, /l[ií]nea de informaci[oó]n/i)
    assert.match(TRANSLATE_SYSTEM_PROMPT, /Never use "línea de consejos"/i)
  })

  it("replaces línea de consejos with natural tip terminology", () => {
    const raw =
      "Se alienta a cualquier persona con información a llamar a la línea de consejos al 555-0100."
    const fixed = preferSpanishTipTerminology(raw)
    assert.match(fixed, /línea de información/)
    assert.doesNotMatch(fixed, /consejos/)
    assert.match(fixed, /555-0100/)
  })
})

describe("translation completeness", () => {
  it("allows enough output tokens for a 5,000-character source (Spanish runs longer)", () => {
    // ~5,000 chars English ≈ 1,300 tokens; Spanish ≈ +30% => ~1,700. Old cap (1,200) truncated.
    assert.ok(TRANSLATE_MAX_TOKENS >= 2400)
  })

  it("keeps the original when the review pass returns nothing or a clipped correction", () => {
    const original =
      "Se solicita a los residentes con videos de cámaras de seguridad que se comuniquen al 555-0100."
    assert.equal(acceptReviewedSpanish(original, undefined), original)
    assert.equal(acceptReviewedSpanish(original, "   "), original)
    assert.equal(acceptReviewedSpanish(original, "Se solicita"), original)
  })

  it("accepts a complete correction", () => {
    const original = "Se solicita a los residentes con videos que llamen al 555-0100."
    const fixed = "Se solicita a los residentes con videos que llamen al 555-0100 para ayudar."
    assert.equal(acceptReviewedSpanish(original, ` ${fixed} `), fixed)
  })
})
