import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  decideAutomationAction,
  easternParts,
  isMondayNineAmHour,
  nextMondayNineLabel,
  weekKeyFor,
} from "@/lib/weekly-campaigns/schedule"

describe("weekly campaign eastern schedule", () => {
  it("treats 9:00 AM Eastern as Monday in both standard and daylight time", () => {
    const winter = new Date("2026-12-07T14:00:00Z")
    const summer = new Date("2026-07-06T13:00:00Z")
    assert.equal(easternParts(winter).weekday, "Mon")
    assert.equal(easternParts(winter).hour, 9)
    assert.equal(isMondayNineAmHour(winter), true)
    assert.equal(weekKeyFor(winter), "2026-12-07")
    assert.equal(easternParts(summer).weekday, "Mon")
    assert.equal(easternParts(summer).hour, 9)
    assert.equal(isMondayNineAmHour(summer), true)
    assert.equal(weekKeyFor(summer), "2026-07-06")
  })

  it("does not treat 8:00 AM Eastern as the Monday start", () => {
    const early = new Date("2026-12-07T13:30:00Z")
    assert.equal(easternParts(early).hour, 8)
    assert.equal(isMondayNineAmHour(early), false)
    assert.match(nextMondayNineLabel(early), /2026-12-07/)
  })

  it("names the following Monday after 9:00 AM Eastern", () => {
    const after = new Date("2026-12-07T15:00:00Z")
    assert.match(nextMondayNineLabel(after), /2026-12-14/)
  })

  it("starts a week once, then refuses a duplicate batch", () => {
    const monday = new Date("2026-12-07T14:05:00Z")
    assert.equal(
      decideAutomationAction({
        enabled: true,
        manual: false,
        now: monday,
        phase: "idle",
        weekKey: null,
        weekBatchExists: false,
        weekBatchIncomplete: false,
      }),
      "start"
    )
    assert.equal(
      decideAutomationAction({
        enabled: true,
        manual: true,
        now: monday,
        phase: "idle",
        weekKey: "2026-12-07",
        weekBatchExists: true,
        weekBatchIncomplete: false,
      }),
      "skip"
    )
  })

  it("plans this week when last week's worker is still marked rendering", () => {
    const tuesday = new Date("2026-12-01T17:00:00Z")
    assert.equal(weekKeyFor(tuesday), "2026-11-30")
    assert.equal(
      decideAutomationAction({
        enabled: true,
        manual: true,
        now: tuesday,
        phase: "rendering",
        weekKey: "2026-11-23",
        weekBatchExists: false,
        weekBatchIncomplete: false,
      }),
      "start"
    )
  })

  it("resumes incomplete work and does not start when automation is off", () => {
    const monday = new Date("2026-12-07T14:05:00Z")
    assert.equal(
      decideAutomationAction({
        enabled: false,
        manual: false,
        now: monday,
        phase: "idle",
        weekKey: null,
        weekBatchExists: false,
        weekBatchIncomplete: false,
      }),
      "skip"
    )
    assert.equal(
      decideAutomationAction({
        enabled: true,
        manual: false,
        now: monday,
        phase: "rendering",
        weekKey: "2026-12-07",
        weekBatchExists: true,
        weekBatchIncomplete: true,
      }),
      "resume"
    )
  })
})
