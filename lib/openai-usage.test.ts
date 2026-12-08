import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  TOKEN_ESTIMATES,
  graphicReviseTokenHold,
  holidayContentTokenHold,
  tokensOrEstimate,
} from "./openai-usage"

describe("TOKEN_ESTIMATES generous holds", () => {
  it("matches the approved Press Center package", () => {
    assert.equal(TOKEN_ESTIMATES.pressReleasePackage, 3_000)
    assert.equal(TOKEN_ESTIMATES.graphicStudioImage, 6_000)
    assert.equal(TOKEN_ESTIMATES.graphicStudioCaption, 0)
    assert.equal(
      TOKEN_ESTIMATES.graphicStudioImage + TOKEN_ESTIMATES.graphicStudioCaption,
      6_000
    )
    assert.equal(TOKEN_ESTIMATES.postPackage, 4_000)
    assert.equal(TOKEN_ESTIMATES.postOpportunities, 3_000)
    assert.equal(TOKEN_ESTIMATES.generateAll, 5_000)
    assert.equal(TOKEN_ESTIMATES.eventPosts, 4_000)
    assert.equal(TOKEN_ESTIMATES.holidayContent, 2_500)
    assert.equal(TOKEN_ESTIMATES.holidayContentWithBackgrounds, 6_000)
    assert.equal(TOKEN_ESTIMATES.localIdeas, 2_000)
    assert.equal(TOKEN_ESTIMATES.communityRequest, 2_000)
    assert.equal(TOKEN_ESTIMATES.graphicStudioRevise, 2_000)
  })

  it("marks helper actions free (0)", () => {
    assert.equal(TOKEN_ESTIMATES.graphicStudioPrepare, 0)
    assert.equal(TOKEN_ESTIMATES.graphicStudioCaption, 0)
    assert.equal(TOKEN_ESTIMATES.customizeMessage, 0)
    assert.equal(TOKEN_ESTIMATES.eventCancellation, 0)
    assert.equal(TOKEN_ESTIMATES.translate, 0)
  })
})

describe("graphicReviseTokenHold", () => {
  it("first revise is free; subsequent hold 2,000", () => {
    assert.equal(graphicReviseTokenHold(0), 0)
    assert.equal(graphicReviseTokenHold(1), 2_000)
    assert.equal(graphicReviseTokenHold(5), 2_000)
  })
})

describe("holidayContentTokenHold", () => {
  it("uses flat text hold without backgrounds", () => {
    assert.equal(holidayContentTokenHold(8, false), 2_500)
  })

  it("scales with backgrounds and hits 6,000 at 4 holidays", () => {
    assert.equal(holidayContentTokenHold(4, true), 6_000)
    assert.ok(holidayContentTokenHold(1, true) < 6_000)
    assert.ok(holidayContentTokenHold(8, true) > 6_000)
    assert.equal(holidayContentTokenHold(12, true), holidayContentTokenHold(99, true))
  })
})

describe("tokensOrEstimate", () => {
  it("allows free (0) estimates without bumping to 1", () => {
    assert.equal(tokensOrEstimate(null, 0), 0)
    assert.equal(tokensOrEstimate(0, 0), 0)
  })

  it("keeps a floor of 1 for positive estimates without usage", () => {
    assert.equal(tokensOrEstimate(null, 6_000), 6_000)
    assert.equal(tokensOrEstimate(undefined, 1), 1)
  })
})
