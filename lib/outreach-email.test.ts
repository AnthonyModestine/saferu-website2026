import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  campaignArticleUrl,
  campaignShareEmail,
  insertPlaceholder,
  parseScheduleTime,
  personalizeOutreach,
  renderOutreachHtml,
  renderOutreachText,
} from "@/lib/outreach-email"

describe("outreach email", () => {
  it("adds the SaferU signature and fills placeholders", () => {
    const body = personalizeOutreach("Hi {{name}} at {{agency}}", {
      email: "ada@example.com",
      name: "Ada",
      agency: "Lansdale PD",
    })
    const text = renderOutreachText(body)
    const html = renderOutreachHtml(body)
    assert.match(text, /Stay Safe,\nThe SaferU Team/)
    assert.match(text, /saferu\.com/)
    assert.match(text, /Better Communication Builds Safer Communities\./)
    assert.match(html, /Stay Safe/)
    assert.match(html, /https:\/\/saferu\.com\/images\/saferu-logo\.png/)
    assert.match(html, /Better Communication Builds Safer Communities\./)
    assert.match(text, /Hi Ada at Lansdale PD/)
    assert.doesNotMatch(text, /\{\{name\}\}/)
  })

  it("writes an article email with the live link", () => {
    const draft = campaignShareEmail({
      title: "Holiday Cooking Fire Safety",
      summary: "Help households cook holiday meals without starting a kitchen fire.",
      whyThisWeek: "Holiday meals mean more cooking than usual.",
      publishedArticleId: "holiday-cooking-fire-safety",
      posts: [
        { headline: "Stay with the stove", message: "Most holiday fires start when food is left alone." },
        { headline: "Turn the burner off" },
      ],
    })
    assert.match(draft.message, /Hi \{\{name\}\}/)
    assert.match(draft.message, /Holiday meals/)
    assert.match(draft.message, /Remind your residents how to avoid becoming a victim: stay with the stove and turn the burner off/i)
    assert.match(draft.message, /Find Holiday Cooking Fire Safety here/)
    assert.match(draft.message, /https:\/\/saferu\.com\/whats-new\/holiday-cooking-fire-safety/)
    assert.equal(
      campaignArticleUrl({ title: "New Year's Eve", publishedArticleId: "new-years-eve" }),
      "https://saferu.com/whats-new/new-years-eve"
    )
  })

  it("keeps a substantial written note and ignores a thin one", () => {
    const thin = campaignShareEmail({
      title: "Package theft",
      summary: "Bring deliveries inside.",
      whyThisWeek: "Deliveries pick up this week.",
      outreachMessage: "Hi {{name}},\n\nRead it: {{articleUrl}}",
      publishedArticleId: "package-theft",
    })
    assert.match(thin.message, /Remind your residents how to avoid becoming a victim/i)
    assert.doesNotMatch(thin.message, /Read it:/)
    const written = `Hi {{name}},\n\nWith the holidays around the corner, packages are landing on millions of doorsteps, which means too many opportunities for package theft. Remind your residents how to avoid becoming a victim: bring packages inside and ask a neighbor to watch the door.\n\nFind Package theft here:\n{{articleUrl}}`
    const draft = campaignShareEmail({
      title: "Package theft",
      summary: "Bring deliveries inside.",
      whyThisWeek: "Deliveries pick up this week.",
      outreachSubject: "A post for this week",
      outreachMessage: written,
      publishedArticleId: "package-theft",
    })
    assert.equal(draft.subject, "A post for this week")
    assert.match(draft.message, /millions of doorsteps/)
    assert.match(draft.message, /https:\/\/saferu\.com\/whats-new\/package-theft/)
    assert.doesNotMatch(draft.message, /\{\{articleUrl\}\}/)
  })

  it("inserts a token at the cursor and accepts a future send time", () => {
    const next = insertPlaceholder("Hi ", 3, 3, "{{name}}")
    assert.equal(next.value, "Hi {{name}}")
    assert.equal(next.cursor, "{{name}}".length + 3)
    const now = Date.parse("2026-12-01T15:00:00Z")
    assert.equal(parseScheduleTime("2026-12-01T15:00:30Z", now), null)
    assert.equal(parseScheduleTime("2026-12-01T16:00:00Z", now), Date.parse("2026-12-01T16:00:00Z"))
  })
})
