/**
 * Graphic Studio billing / output-usability / customer-message guards.
 * Run: npx --yes tsx --require ./scripts/ai-eval/shim-server-only.cjs --test lib/graphic-studio/graphic-billing.test.ts
 */

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { graphicStudioErrorMessage, graphicStudioErrorPayload } from "@/lib/ai-result"
import { TOKEN_ESTIMATES } from "@/lib/openai-usage"
import {
  graphicGenerateSettleTokens,
  graphicImageIsUsable,
  graphicQaFailureMessage,
} from "./graphic-billing"
import { loadLogoAsset } from "./logo-assets"

const realPng = `data:image/png;base64,${Buffer.alloc(4096, 7).toString("base64")}`

describe("graphicImageIsUsable (empty-output guard)", () => {
  it("accepts a real-sized image data URL", () => {
    assert.equal(graphicImageIsUsable(realPng), true)
  })
  it("rejects empty / tiny / non-image / malformed payloads", () => {
    assert.equal(graphicImageIsUsable(""), false)
    assert.equal(graphicImageIsUsable(undefined), false)
    assert.equal(graphicImageIsUsable("data:image/png;base64,"), false)
    assert.equal(graphicImageIsUsable("data:image/png;base64,AAAA"), false)
    assert.equal(graphicImageIsUsable("data:text/plain;base64,QUJD"), false)
    assert.equal(graphicImageIsUsable("not a data url"), false)
  })
})

describe("graphicGenerateSettleTokens", () => {
  const imageEstimate = TOKEN_ESTIMATES.graphicStudioImage
  const captionEstimate = TOKEN_ESTIMATES.graphicStudioCaption

  it("holds generate at image estimate only when caption is free (0)", () => {
    assert.equal(imageEstimate, 6_000)
    assert.equal(captionEstimate, 0)
    assert.equal(imageEstimate + captionEstimate, 6_000)
  })

  it("does not bill caption usage when captionEstimate is free (0)", () => {
    const total = graphicGenerateSettleTokens({
      imageTokensUsed: undefined,
      imageEstimate,
      captionOk: true,
      captionTokensUsed: 412,
      captionEstimate: 0,
    })
    assert.equal(total, imageEstimate)
  })

  it("bills image estimate only when caption fails", () => {
    assert.equal(
      graphicGenerateSettleTokens({
        imageEstimate,
        captionOk: false,
        captionEstimate,
      }),
      imageEstimate
    )
  })

  it("adds caption estimate only when caption is billable", () => {
    assert.equal(
      graphicGenerateSettleTokens({
        imageEstimate,
        captionOk: true,
        captionEstimate: 500,
      }),
      imageEstimate + 500
    )
  })

  it("prefers reported image usage when present", () => {
    assert.equal(
      graphicGenerateSettleTokens({
        imageTokensUsed: 9000,
        imageEstimate,
        captionOk: false,
        captionEstimate,
      }),
      9000
    )
  })

  it("never settles zero for a billable image estimate", () => {
    assert.ok(
      graphicGenerateSettleTokens({ imageEstimate: 1, captionOk: false, captionEstimate: 0 }) >= 1
    )
  })
})

describe("customer-facing Graphic Studio failure copy", () => {
  it("QA failure with provider/internal detail is replaced by safe copy + no-charge + next step", () => {
    for (const detail of [
      "OPENAI_API_KEY missing",
      "Invalid QA JSON: Required at defects",
      "Empty QA response",
      "ECONNRESET",
      undefined,
    ]) {
      const msg = graphicQaFailureMessage(detail)
      assert.match(msg, /not charged/i)
      assert.match(msg, /try Generate again/i)
      assert.doesNotMatch(msg, /OPENAI_API_KEY|JSON|ECONN|Required at/)
    }
  })
  it("QA failure with a real visual defect surfaces it (clipped) and says not charged", () => {
    const msg = graphicQaFailureMessage("Headline text is clipped at the right edge")
    assert.match(msg, /clipped at the right edge/)
    assert.match(msg, /not charged/i)
  })
  it("revise QA failure reassures the current graphic is unchanged", () => {
    assert.match(graphicQaFailureMessage("Logo distorted", "revise"), /current graphic is unchanged/i)
  })
  it("missing key / credits / unknown errors never leak ops instructions", () => {
    for (const [reason, detail] of [
      ["missing_api_key", undefined],
      ["openai_error", "insufficient credit billing"],
      ["openai_error", "429 rate"],
      ["openai_error", "boom"],
      ["empty_response", undefined],
    ] as const) {
      const msg = graphicStudioErrorMessage(reason, detail)
      assert.doesNotMatch(msg, /OPENAI_API_KEY|Vercel|platform\.openai\.com|redeploy/i, `${reason}/${detail}`)
    }
    assert.match(graphicStudioErrorMessage("openai_error", "boom"), /not charged/i)
  })
  it("only real logo placement failures point customers to Agency Settings", () => {
    assert.match(
      graphicStudioErrorMessage(
        "openai_error",
        "Could not place the agency logo file on the graphic."
      ),
      /Agency Settings/i
    )
    assert.match(
      graphicStudioErrorMessage(
        "openai_error",
        "OpenAI could not generate the graphic with your agency logo."
      ),
      /Agency Settings/i
    )
    // Generic provider failures must not blame the customer's logo setup.
    assert.doesNotMatch(
      graphicStudioErrorMessage("openai_error", "Image generation failed."),
      /Agency Settings/i
    )
    assert.doesNotMatch(
      graphicStudioErrorMessage("openai_error", "model overloaded"),
      /Agency Settings|agency logo/i
    )
  })
  it("payload carries the structured code", () => {
    assert.equal(graphicStudioErrorPayload("qa_failed", "x").code, "qa_failed")
  })
})

describe("logo path handling", () => {
  it("rejects path traversal out of /public", async () => {
    assert.equal(await loadLogoAsset("/../package.json"), null)
    assert.equal(await loadLogoAsset("/../../.env.local"), null)
    assert.equal(await loadLogoAsset("//../package.json"), null)
  })
  it("returns null (no throw) for blank / unsupported schemes", async () => {
    assert.equal(await loadLogoAsset(""), null)
    assert.equal(await loadLogoAsset(null), null)
    assert.equal(await loadLogoAsset("file:///etc/passwd"), null)
  })
})
