import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { preferSpanishTipTerminology } from "./pio-translate-ai"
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
