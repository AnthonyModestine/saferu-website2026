import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  filterEssentialSafetyConstraints,
  scrubVisualIdeaForApprovedCopy,
} from "./essential-safety-constraints"
import { compileLeanImagePrompt } from "./lean-image-prompt"

describe("research/image phone-text conflict scrub", () => {
  it("scrubs staging holiday visual concept that demanded phone-screen gift-card text", () => {
    const concept =
      "Hand holding a phone with a warning message demanding gift card payment, next to a government building icon with a 'no gift cards' symbol over it."
    const details = [
      "Red warning icon on the phone screen",
      "Text on phone or pop-up: 'Pay with gift card now!'",
      "A simple government building symbol with a slashed gift card icon layered over it",
    ]
    const scrubbed = scrubVisualIdeaForApprovedCopy(concept, {
      approvedHeadline: "Spot Gift Card Scam Demands",
      approvedMessage:
        "Government agencies will never ask for payment with gift cards. Scammers use urgent threats to trick you—if someone demands gift card payment, hang up or delete the message immediately.",
    })
    assert.doesNotMatch(scrubbed, /Pay with gift card now/i)
    const filtered = filterEssentialSafetyConstraints(details)
    assert.ok(!filtered.some((d) => /Pay with gift card now/i.test(d)))
    assert.ok(!filtered.some((d) => /Text on phone/i.test(d)))

    const prompt = compileLeanImagePrompt({
      approvedHeadline: "Spot Gift Card Scam Demands",
      approvedMessage:
        "Government agencies will never ask for payment with gift cards. Scammers use urgent threats to trick you—if someone demands gift card payment, hang up or delete the message immediately.",
      visualIdea: concept,
      importantVisualDetails: details,
      style: "Modern",
      hasLogoReference: false,
    })
    assert.match(prompt, /phone-screen messages/)
    assert.doesNotMatch(prompt, /Pay with gift card now/i)
  })
})
