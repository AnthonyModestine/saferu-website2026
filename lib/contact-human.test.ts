import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { issueContactHumanChallenge, verifyContactHumanChallenge } from "./contact-human"
import { contactBodyHasFile, plainContactMessage } from "./contact-message"

describe("contact human check", () => {
  it("accepts the right answer only after a few seconds", () => {
    const now = 1_700_000_000_000
    const issued = issueContactHumanChallenge(now, "test-secret", () => 0)
    assert.match(issued.prompt, /What is 2 \+ 2\?/)
    assert.equal(verifyContactHumanChallenge(issued.token, "4", now + 1000, "test-secret"), false)
    assert.equal(verifyContactHumanChallenge(issued.token, "4", now + 4000, "test-secret"), true)
    assert.equal(verifyContactHumanChallenge(issued.token, "5", now + 4000, "test-secret"), false)
    assert.equal(
      verifyContactHumanChallenge(issued.token, "4", now + 31 * 60 * 1000, "test-secret"),
      false
    )
  })
})

describe("contact messages stay text", () => {
  it("rejects file fields and strips embedded files and tags", () => {
    assert.equal(contactBodyHasFile({ message: "hi", file: "x" }), true)
    assert.equal(contactBodyHasFile({ message: "hi" }), false)
    const cleaned = plainContactMessage(
      'Hello <script>alert(1)</script> data:application/pdf;base64,' + "A".repeat(50)
    )
    assert.equal(cleaned.includes("<script>"), false)
    assert.match(cleaned, /Hello/)
    assert.match(cleaned, /\[file removed\]/)
  })
})
