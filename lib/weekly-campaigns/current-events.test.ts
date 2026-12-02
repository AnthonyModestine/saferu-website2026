import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  formatCurrentEventsBrief,
  nationalCurrentEventsPrompt,
  parseCurrentEvents,
} from "@/lib/weekly-campaigns/current-events"

describe("weekly campaign current events", () => {
  it("asks for weather, warnings, and awareness weeks before writing", () => {
    const prompt = nationalCurrentEventsPrompt("Today is Tuesday, December 1, 2026.")
    assert.match(prompt, /cold stretch/i)
    assert.match(prompt, /National Hurricane Center/)
    assert.match(prompt, /drug take-back/i)
    assert.match(prompt, /Child Passenger Safety Week/)
    assert.match(prompt, /FBI/)
    assert.match(prompt, /Do not invent/)
  })

  it("keeps a sourced cold-weather alert and drops an unsourced hurricane", () => {
    const events = parseCurrentEvents({
      events: [
        {
          title: "Cold weather across much of the country",
          kind: "weather",
          summary: "A cold pattern covers the central and eastern United States this week.",
          whyThisWeek: "Agencies should share heating and pipe safety before the coldest nights.",
          sourceName: "National Weather Service",
          sourceUrl: "https://www.weather.gov/alerts",
          audience: "emergency_management",
        },
        {
          title: "Hurricane offshore",
          kind: "weather",
          summary: "A hurricane is coming.",
          whyThisWeek: "This week.",
          sourceName: "NHC",
          sourceUrl: "not-a-url",
          audience: "fire",
        },
      ],
    })
    assert.equal(events.length, 1)
    assert.equal(events[0]?.title, "Cold weather across much of the country")
    const brief = formatCurrentEventsBrief(events)
    assert.match(brief, /At least one article must teach one of them/)
    assert.match(brief, /https:\/\/www\.weather\.gov\/alerts/)
  })

  it("tells the planner not to invent an event when the search is empty", () => {
    const brief = formatCurrentEventsBrief([])
    assert.match(brief, /Do not invent a hurricane/)
    assert.match(brief, /drug take-back/i)
  })
})
