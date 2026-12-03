import assert from "node:assert/strict"
import test from "node:test"
import { summarizeDraftUse } from "./metrics-draft-use"

test("a copied draft counts once, and a second copy does not raise the rate", () => {
  const summary = summarizeDraftUse(
    [
      { id: "a", agencyId: "1", generationType: "new_press_release" },
      { id: "b", agencyId: "1", generationType: "video_request" },
      { id: "c", agencyId: "2", generationType: "new_press_release" },
    ],
    [
      { generationSessionId: "a", actionType: "press_release_copied" },
      { generationSessionId: "a", actionType: "facebook_copied" },
      { generationSessionId: "b", actionType: "spanish_generated" },
    ]
  )
  assert.equal(summary.kept, 1)
  assert.equal(summary.total, 3)
  assert.equal(summary.percent, 33)
  assert.equal(summary.repeatAgencies, 1)
  assert.equal(summary.agenciesWithBothTools, 1)
})

test("an empty period has no keep rate", () => {
  const summary = summarizeDraftUse([], [])
  assert.equal(summary.percent, null)
  assert.equal(summary.kept, 0)
})
