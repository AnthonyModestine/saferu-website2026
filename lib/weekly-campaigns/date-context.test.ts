import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  buildCampaignDateContext,
  parseWeekLabelDate,
  upcomingHolidayYear,
  upcomingNewYearsYear,
} from "@/lib/weekly-campaigns/date-context"

describe("weekly-campaigns date context", () => {
  it("resolves New Year's as next year when planning in late November 2026", () => {
    const lateNov = new Date("2026-11-30T15:00:00-05:00")
    assert.equal(upcomingNewYearsYear(lateNov), 2027)
    assert.equal(upcomingHolidayYear(1, 1, lateNov), 2027)
  })

  it("keeps New Year's as current year in early January", () => {
    const jan2 = new Date("2027-01-02T12:00:00-05:00")
    assert.equal(upcomingNewYearsYear(jan2), 2027)
  })

  it("uses weekLabel publication window instead of hardcoded 2025", () => {
    const ctx = buildCampaignDateContext({
      weekLabel: "Week of Nov 30, 2026",
      now: new Date("2020-01-01T12:00:00Z"),
    })
    assert.equal(ctx.publicationYear, 2026)
    assert.equal(ctx.upcomingNewYearsYear, 2027)
    assert.match(ctx.promptBlock, /2027/)
    assert.doesNotMatch(ctx.promptBlock, /\b2025\b/)
    assert.match(ctx.promptBlock, /Do NOT stamp a calendar year/i)
  })

  it("tells a December plan that Thanksgiving has already passed", () => {
    const ctx = buildCampaignDateContext({ now: new Date("2026-12-01T17:00:00Z") })
    assert.match(ctx.promptBlock, /Thanksgiving/)
    assert.match(ctx.promptBlock, /already past/i)
    assert.doesNotMatch(ctx.promptBlock, /Christmas/)
  })

  it("parses common weekLabel formats", () => {
    const a = parseWeekLabelDate("Week of November 30, 2026")
    assert.ok(a)
    assert.equal(a!.getFullYear(), 2026)

    const b = parseWeekLabelDate("December 2026 holiday pack")
    assert.ok(b)
    assert.equal(b!.getFullYear(), 2026)
  })
})
