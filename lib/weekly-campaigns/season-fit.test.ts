import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { offSeasonReason, seasonLockLine } from "@/lib/weekly-campaigns/season-fit"

const DECEMBER = new Date("2026-12-01T17:00:00Z")
const JUNE = new Date("2026-06-15T16:00:00Z")

describe("weekly campaign season", () => {
  it("rejects a June cookout article in December", () => {
    const reason = offSeasonReason(
      [
        "Keep Cookout Fires in the Grill",
        "Help residents prevent grill fires from spreading during summer cookouts.",
        "June is a good time to share these reminders before residents fire up their grills for summer cookouts.",
      ].join("\n"),
      DECEMBER
    )
    assert.match(reason || "", /December/)
    assert.match(reason || "", /June/)
  })

  it("keeps December holiday cooking and package theft", () => {
    assert.equal(
      offSeasonReason(
        "Holiday Cooking Fire Safety. Holiday meals mean more time at the stove. Keep the tree three feet from the fireplace.",
        DECEMBER
      ),
      null
    )
    assert.equal(
      offSeasonReason("Package theft. Residents may bring porch deliveries inside in December.", DECEMBER),
      null
    )
  })

  it("allows a cookout article in June and rejects Christmas then", () => {
    assert.equal(offSeasonReason("Keep Cookout Fires in the Grill. June cookouts.", JUNE), null)
    assert.match(offSeasonReason("Christmas tree fires this week.", JUNE) || "", /June/)
  })

  it("tells the planner the real month", () => {
    const line = seasonLockLine(DECEMBER)
    assert.match(line, /December 2026/)
    assert.match(line, /winter/)
    assert.match(line, /summer cookout/i)
  })
})