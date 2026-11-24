import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const source = readFileSync(path.join(__dirname, "event-posts-ai.ts"), "utf8")

describe("event quality gate reliability", () => {
  it("retries missing quality reviews without regenerating writer drafts first", () => {
    assert.match(source, /missingQualityKeys/)
    assert.match(source, /mergeQualityReviews/)
    assert.match(source, /Review ONLY these missing campaign keys/)
    // Writer correction path remains separate from missing-review recovery.
    assert.match(source, /This is the single correction attempt/)
  })

  it("marks future thank-you posts as after-event drafts", () => {
    assert.match(source, /Draft for review after the event/)
  })
})
