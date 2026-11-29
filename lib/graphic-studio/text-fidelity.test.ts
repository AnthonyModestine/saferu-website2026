import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  compareExtractedText,
  diffApprovedText,
  fidelityTokens,
  meaningEqual,
  textFidelityBlocksPublish,
  textFidelityNeedsHumanReview,
} from "./text-fidelity"

describe("text-fidelity", () => {
  it("treats minor punctuation as meaning-equal", () => {
    assert.equal(
      meaningEqual(
        "Don’t Pay Scammers With Gift Cards",
        "Don't Pay Scammers With Gift Cards"
      ),
      true
    )
  })

  it("detects meaning-changing negation loss", () => {
    assert.equal(meaningEqual("Don't Pay Scammers", "Pay Scammers"), false)
    assert.equal(meaningEqual("Never ignore the alarm", "Ignore the alarm"), false)
  })

  it("confirms mismatch vs uncertain", () => {
    const mismatch = compareExtractedText({
      expectedHeadline: "Car Seat Safety for Children",
      expectedMessage: "Always use the right car seat.",
      extractedHeadline: "Wrong Title",
      extractedMessage: "Always use the right car seat.",
      headlineConfidence: "high",
      messageConfidence: "high",
    })
    assert.equal(mismatch.headlineStatus, "mismatch")
    assert.equal(textFidelityBlocksPublish(mismatch), true)

    const uncertain = compareExtractedText({
      expectedHeadline: "Car Seat Safety for Children",
      expectedMessage: "Always use the right car seat.",
      extractedHeadline: "Car Seat Safety for Children?",
      extractedMessage: "Always use the right car seat.",
      headlineConfidence: "low",
      messageConfidence: "high",
    })
    assert.equal(uncertain.headlineStatus, "uncertain")
    assert.equal(textFidelityBlocksPublish(uncertain), false)
    assert.equal(textFidelityNeedsHumanReview(uncertain), true)
  })
})

describe("diffApprovedText: formatting-only differences never flag", () => {
  const bulleted = "• Lock your vehicle doors\n• Take your keys with you\n• Remove visible valuables"

  it("bullets vs plain line breaks vs single line are identical", () => {
    assert.equal(
      diffApprovedText(bulleted, "Lock your vehicle doors Take your keys with you Remove visible valuables")
        .severity,
      "none"
    )
    assert.equal(
      diffApprovedText(
        bulleted,
        "- Lock your vehicle doors\n- Take your keys with you\n- Remove visible valuables"
      ).severity,
      "none"
    )
    assert.equal(
      diffApprovedText(
        bulleted,
        "1. Lock your vehicle doors\n2. Take your keys with you\n3. Remove visible valuables"
      ).severity,
      "none"
    )
    assert.equal(
      diffApprovedText(bulleted, "✓ Lock your vehicle doors\r\n✓ Take your keys with you\r\n✓ Remove visible valuables")
        .severity,
      "none"
    )
  })

  it("ignores case, smart quotes, ampersands, trailing punctuation and wrapped lines", () => {
    assert.equal(
      diffApprovedText(
        "Don't leave valuables in plain sight & lock up.",
        "DON’T LEAVE VALUABLES\nIN PLAIN SIGHT AND LOCK UP"
      ).severity,
      "none"
    )
    assert.equal(diffApprovedText("Do not pay with gift cards", "Don't pay with gift cards").severity, "none")
    assert.equal(diffApprovedText("Lock it or leave it!", "Lock It. Or Leave It?").severity, "none")
    assert.equal(
      diffApprovedText("Call 555-0199 with tips", "Call 555 0199 with tips").severity,
      "none"
    )
  })

  it("tokenizer drops list markers but keeps real numbers", () => {
    assert.deepEqual(fidelityTokens("• Call 911\n- Lock up"), ["call", "911", "lock", "up"])
  })
})

describe("diffApprovedText: realistic headline / caption mismatches", () => {
  it("changed headline words are material (swapped key action word)", () => {
    const r = diffApprovedText("Lock It or Leave It", "Lock It and Lose It")
    assert.equal(r.severity, "material")
    assert.ok(r.criticalChanges.some((c) => c.startsWith("leave")))
  })

  it("dropped negation is material even in a long message", () => {
    const r = diffApprovedText(
      "Never leave your keys or a spare fob inside the vehicle overnight.",
      "Leave your keys or a spare fob inside the vehicle overnight."
    )
    assert.equal(r.severity, "material")
    assert.ok(r.criticalChanges.some((c) => c.includes("never")))
  })

  it("added negation is material", () => {
    const r = diffApprovedText("Lock your doors every night", "Do not lock your doors every night")
    assert.equal(r.severity, "material")
  })

  it("changed phone number or 911 is material even though it is one character", () => {
    assert.equal(
      diffApprovedText("Report tips to 555-0199", "Report tips to 555-0198").severity,
      "material"
    )
    assert.equal(diffApprovedText("Call 911 right away", "Call 91 right away").severity, "material")
  })

  it("a single misspelled word is 'spelling' (auto-revise once, still billable)", () => {
    const head = diffApprovedText("Lock It or Leave It", "Lock It or Leav It")
    assert.equal(head.severity, "spelling")
    assert.deepEqual(head.typos, [["leave", "leav"]])
    const msg = diffApprovedText(
      "Remove valuables and lock your vehicle",
      "Remove valuabels and lock your vehicl"
    )
    assert.equal(msg.severity, "spelling")
    assert.equal(msg.typos.length, 2)
  })

  it("several typos escalate to moderate", () => {
    const r = diffApprovedText(
      "Remove valuables and lock your vehicle tonight",
      "Remove valuabels and locc your vehicl tonigt"
    )
    assert.equal(r.severity, "moderate")
  })

  it("one wrong word in a short caption is moderate, not material", () => {
    const r = diffApprovedText("Lock your vehicle and take your keys", "Lock your vehicle and take your valuables")
    assert.equal(r.severity, "moderate")
    assert.deepEqual(r.missingWords, ["keys"])
    assert.deepEqual(r.addedWords, ["valuables"])
  })

  it("one dropped filler word in a long caption is only a minor note", () => {
    const r = diffApprovedText(
      "Thieves target vehicles with visible valuables, so remove them and lock the doors",
      "Thieves target vehicles with valuables, so remove them and lock the doors"
    )
    assert.equal(r.severity, "minor")
  })

  it("plural / tense drift is minor, not a defect", () => {
    assert.equal(diffApprovedText("Lock your vehicle", "Lock your vehicles").severity, "minor")
  })

  it("clipped / truncated message is material", () => {
    const r = diffApprovedText(
      "Lock your vehicle, take your keys, and remove visible valuables before you walk away",
      "Lock your vehicle, take your keys"
    )
    assert.equal(r.severity, "material")
  })

  it("an unrelated caption is material", () => {
    assert.equal(
      diffApprovedText("Lock It or Leave It", "Summer Pool Safety For Kids").severity,
      "material"
    )
  })
})
