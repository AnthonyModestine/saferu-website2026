import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  CONSECUTIVE_GRAPHIC_FAILURE_LIMIT,
  shouldWarnConsecutiveGraphicFailures,
} from "@/lib/weekly-campaigns/graphic-streak"

describe("consecutive graphic failure streak", () => {
  it("warns at three failures in a row", () => {
    assert.equal(CONSECUTIVE_GRAPHIC_FAILURE_LIMIT, 3)
    assert.equal(shouldWarnConsecutiveGraphicFailures(0), false)
    assert.equal(shouldWarnConsecutiveGraphicFailures(2), false)
    assert.equal(shouldWarnConsecutiveGraphicFailures(3), true)
    assert.equal(shouldWarnConsecutiveGraphicFailures(4), true)
  })
})
