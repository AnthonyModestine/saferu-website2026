import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { agencyCopyRules, agencyVoiceName, articleGoalLines } from "@/lib/weekly-campaigns/agency-voice"

describe("agency voice", () => {
  it("names the department that is posting", () => {
    assert.equal(agencyVoiceName("police"), "a local police department")
    assert.match(agencyCopyRules("fire"), /fire department/i)
    assert.match(agencyCopyRules("police"), /goal of this article/i)
    assert.match(agencyCopyRules("police"), /layout of the words/i)
    assert.match(agencyCopyRules("police"), /\[agency name\]/)
    assert.match(agencyCopyRules("fire"), /three feet/i)
    assert.match(agencyCopyRules("police"), /our area/i)
    assert.match(agencyCopyRules("police"), /Arizona and California/)
  })

  it("states the article goal for every graphic message", () => {
    const lines = articleGoalLines({
      title: "Package safety",
      summary: "Help residents bring deliveries inside.",
      whyThisWeek: "Holiday deliveries are sitting on porches.",
      agencyAudience: "police",
    })
    assert.match(lines, /Goal of this article: Help residents bring deliveries inside/)
    assert.match(lines, /police department/)
  })
})
