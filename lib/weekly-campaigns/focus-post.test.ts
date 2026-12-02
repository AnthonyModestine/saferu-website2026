import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { focusPostPrompt } from "@/lib/weekly-campaigns/focus-post"
import type { WeeklyCampaign, WeeklyCampaignPost } from "@/lib/weekly-campaigns/types"

describe("focus a graphic on its article", () => {
  it("asks for a holiday message instead of a generic kitchen tip", () => {
    const campaign = {
      title: "Holiday Cooking Fire Safety",
      summary: "Help households cook holiday meals without starting a kitchen fire.",
      whyThisWeek: "Holiday meals mean more cooking than usual.",
      agencyAudience: "fire",
    } as WeeklyCampaign
    const post = {
      topic: "Unattended cooking",
      headline: "Stay In the Kitchen",
      message:
        "Most kitchen fires start when food is left unattended. If you need to step away, turn off the stove—even for a minute.",
      caption: "Stay with your cooking.",
    } as WeeklyCampaignPost
    const prompt = focusPostPrompt(campaign, post)
    assert.match(prompt, /Holiday Cooking Fire Safety/)
    assert.match(prompt, /holiday cooking message/i)
    assert.match(prompt, /Stay In the Kitchen/)
    assert.match(prompt, /couple of seconds/i)
    assert.match(prompt, /\[agency name\]/)
    assert.match(prompt, /why the action matters/i)
    assert.match(prompt, /a bit more educational/i)
    assert.match(prompt, /our area/i)
    assert.doesNotMatch(prompt, /15–35/)
    assert.doesNotMatch(prompt, /3–10/)
  })
})