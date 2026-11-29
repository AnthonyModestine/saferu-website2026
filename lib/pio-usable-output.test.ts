import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, it } from "node:test"
import {
  communityRequestHasUsableContent,
  eventCampaignHasUsableContent,
  holidayMessagesHaveUsableContent,
  noUsableDraftMessage,
  singlePostHasUsableContent,
  textHasUsableContent,
} from "./pio-usable-output"

describe("communityRequestHasUsableContent", () => {
  it("is false for null / empty / whitespace (hard-withheld request)", () => {
    assert.equal(communityRequestHasUsableContent({ communityRequest: null }), false)
    assert.equal(communityRequestHasUsableContent({ communityRequest: "" }), false)
    assert.equal(communityRequestHasUsableContent({ communityRequest: "  \n " }), false)
  })
  it("is false for a bare 911 safety line and/or tip-line label (real regression)", () => {
    assert.equal(
      communityRequestHasUsableContent({ communityRequest: "For emergencies, please call 911." }),
      false
    )
    assert.equal(
      communityRequestHasUsableContent({
        communityRequest: "For emergencies, please call 911.\n\nTip line: 555-0100",
      }),
      false
    )
  })
  it("is true when substantive request text exists", () => {
    assert.equal(
      communityRequestHasUsableContent({
        communityRequest:
          "Request for Information: Burglary on Oak Street\n\nThe Riverside Police Department is asking neighbors with doorbell video to check footage from overnight.\n\nFor emergencies, please call 911.\n\nTip line: 555-0100",
      }),
      true
    )
  })
})

describe("eventCampaignHasUsableContent", () => {
  it("is false for needs_human_review with no posts (must not be charged)", () => {
    assert.equal(eventCampaignHasUsableContent({ status: "needs_human_review", posts: [] }), false)
  })
  it("is false when approved but every message is blank", () => {
    assert.equal(
      eventCampaignHasUsableContent({ status: "approved", posts: [{ message: "  " }, { message: "" }] }),
      false
    )
  })
  it("is false when status is not approved even if a message exists", () => {
    assert.equal(
      eventCampaignHasUsableContent({ status: "needs_human_review", posts: [{ message: "Hi" }] }),
      false
    )
  })
  it("is true for an approved campaign with at least one message", () => {
    assert.equal(
      eventCampaignHasUsableContent({ status: "approved", posts: [{ message: "Join us Saturday." }] }),
      true
    )
  })
})

describe("single / text / holiday guards", () => {
  it("singlePostHasUsableContent", () => {
    assert.equal(singlePostHasUsableContent({ message: "" }), false)
    assert.equal(singlePostHasUsableContent({ message: undefined }), false)
    assert.equal(singlePostHasUsableContent({ message: "Event cancelled." }), true)
  })
  it("textHasUsableContent", () => {
    assert.equal(textHasUsableContent(""), false)
    assert.equal(textHasUsableContent("   "), false)
    assert.equal(textHasUsableContent(null), false)
    assert.equal(textHasUsableContent("Hola"), true)
  })
  it("holidayMessagesHaveUsableContent", () => {
    assert.equal(holidayMessagesHaveUsableContent({}), false)
    assert.equal(holidayMessagesHaveUsableContent({ a: " " }), false)
    assert.equal(holidayMessagesHaveUsableContent(undefined), false)
    assert.equal(holidayMessagesHaveUsableContent({ a: "", b: "Happy holidays" }), true)
  })
})

describe("noUsableDraftMessage", () => {
  it("always states the customer was not charged and never leaks tokens/internals", () => {
    const msg = noUsableDraftMessage(["Confirm the date.", "", null])
    assert.match(msg, /not charged/i)
    assert.match(msg, /Confirm the date\./)
    assert.doesNotMatch(msg, /token|openai|reservation/i)
  })
  it("has a default hint when no reasons exist", () => {
    assert.match(noUsableDraftMessage([]), /try again/i)
  })
})

/**
 * Regression guard: every non-generate-all Press Center AI route must run its
 * usable-content check BEFORE settling (charging) tokens, and must abandon on failure.
 */
describe("route billing policy (source scan)", () => {
  const root = process.cwd()
  const routes: Array<{ file: string; guard: string }> = [
    { file: "app/api/pio/generate-community-request/route.ts", guard: "communityRequestHasUsableContent(" },
    { file: "app/api/pio/generate-event-posts/route.ts", guard: "eventCampaignHasUsableContent(" },
    { file: "app/api/pio/generate-event-cancellation/route.ts", guard: "singlePostHasUsableContent(" },
    { file: "app/api/pio/translate/route.ts", guard: "textHasUsableContent(" },
    { file: "app/api/pio/customize-message/route.ts", guard: "textHasUsableContent(" },
    { file: "app/api/pio/holiday-content/route.ts", guard: "holidayMessagesHaveUsableContent(" },
  ]
  for (const { file, guard } of routes) {
    it(`${file}: guard precedes settle`, () => {
      const src = readFileSync(path.join(root, file), "utf8")
      // Import lines do not contain "(", so the first match is the call site.
      // (customize-message has an earlier Post Generator "generate" settle path; we only
      // check the settle that follows the guard.)
      const first = src.indexOf(guard)
      assert.ok(first > -1, `${guard} must be called`)
      const settleAfterGuard = src.indexOf("settleAiTokens(", first)
      assert.ok(settleAfterGuard > first, "settleAiTokens must come after the usable-content guard")
      const between = src.slice(first, settleAfterGuard)
      assert.match(between, /abandonAiTokens\(/, "guard failure must abandon the reservation")
    })
  }
})
