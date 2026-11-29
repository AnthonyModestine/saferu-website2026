import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { X_SHORTENED_REVIEW_NOTE, X_POST_MAX, ensureXPostWithinLimit } from "./x-post-limit"
import { finalizeCancellationDraft } from "./event-cancellation-ai"

const S1 = "The Riverside Spring Safety Fair planned for Saturday, April 4 at Memorial Park is cancelled because of expected severe weather."
const S2 = "We are sorry for the inconvenience and appreciate your understanding as we put the safety of every family first."
const S3 = "Watch our page for a new date once the forecast clears and the park is safe to use again for everyone."
const LONG = `${S1} ${S2} ${S3}`

const FITS = "Spring Safety Fair is cancelled due to severe weather. Watch our page for a new date."

describe("ensureXPostWithinLimit", () => {
  it("returns a fitting post untouched", async () => {
    assert.ok(LONG.length > X_POST_MAX)
    const out = await ensureXPostWithinLimit(FITS)
    assert.deepEqual(out, { text: FITS, method: "as_is", shortened: false, degraded: false })
  })

  it("prefers a model rewrite that fits over any deterministic cut", async () => {
    let calls = 0
    const out = await ensureXPostWithinLimit(LONG, {
      retry: async (current, length) => {
        calls++
        assert.equal(current, LONG)
        assert.equal(length, LONG.length)
        return FITS
      },
    })
    assert.equal(calls, 1)
    assert.equal(out.method, "retry")
    assert.equal(out.text, FITS)
    assert.equal(out.shortened, false)
  })

  it("does not hard-fail when the retry throws: shortens at a sentence boundary", async () => {
    const out = await ensureXPostWithinLimit(LONG, {
      retry: async () => {
        throw new Error("openai down")
      },
    })
    assert.equal(out.method, "shortened")
    assert.ok(out.text.length <= X_POST_MAX)
    assert.ok(out.text.endsWith("."), out.text)
    assert.ok(!out.text.includes("…"))
    assert.equal(out.degraded, false)
    assert.ok(out.text.startsWith(S1))
  })

  it("does not hard-fail when the retry is empty or still too long", async () => {
    const empty = await ensureXPostWithinLimit(LONG, { retry: async () => "" })
    assert.ok(empty.text.length <= X_POST_MAX && empty.text.endsWith("."))
    const stillLong = await ensureXPostWithinLimit(LONG, { retry: async () => `${S1} ${S2} ${S3} ${S1}` })
    assert.equal(stillLong.method, "shortened")
    assert.ok(stillLong.text.length <= X_POST_MAX)
    assert.ok(stillLong.text.endsWith("."))
  })

  it("retries at most maxRetries times", async () => {
    let calls = 0
    await ensureXPostWithinLimit(LONG, {
      retry: async () => {
        calls++
        return `${LONG} again`
      },
      maxRetries: 2,
    })
    assert.equal(calls, 2)
  })

  it("flags degraded when a single sentence had to be cut", async () => {
    const one =
      "Police are asking residents near Oak Avenue, 4th Street, and the surrounding neighborhoods to review any home security camera footage from Friday night, particularly between nine and eleven o'clock, because detectives believe a vehicle of interest passed through the area, and they need every available recording to build a timeline."
    const out = await ensureXPostWithinLimit(one)
    assert.ok(out.text.length <= X_POST_MAX)
    assert.match(out.text, /[.!?]$/)
    assert.equal(out.shortened, true)
    assert.equal(out.degraded, true)
  })

  it("always respects a custom max", async () => {
    const out = await ensureXPostWithinLimit(LONG, { max: 150 })
    assert.ok(out.text.length <= 150)
    assert.ok(out.text.length > 0)
  })
})

describe("finalizeCancellationDraft (O-2)", () => {
  const base = {
    postTitle: "Event Cancelled",
    message: LONG,
    callToAction: "",
    suggestedImage: "Cancelled graphic",
    detailsToVerify: [] as string[],
  }

  it("X over 280 no longer hard-fails: a successful rewrite is used", async () => {
    const draft = await finalizeCancellationDraft(base, { channel: "X", isReschedule: false }, async () => FITS)
    assert.equal(draft.message, FITS)
    assert.deepEqual(draft.detailsToVerify, [])
  })

  it("X over 280 with no usable rewrite is shortened at a sentence boundary with a review note", async () => {
    const draft = await finalizeCancellationDraft(base, { channel: "X", isReschedule: false }, async () => null)
    assert.ok(draft.message.length <= 280)
    assert.ok(draft.message.endsWith("."))
    assert.ok(draft.message.startsWith(S1))
    assert.ok(draft.detailsToVerify.includes(X_SHORTENED_REVIEW_NOTE))
  })

  it("X without a retry function still returns a usable post", async () => {
    const draft = await finalizeCancellationDraft(base, { channel: "X", isReschedule: true })
    assert.ok(draft.message.length > 0 && draft.message.length <= 280)
  })

  it("Facebook is never clipped to 280", async () => {
    const draft = await finalizeCancellationDraft(base, { channel: "Facebook", isReschedule: false })
    assert.equal(draft.message, LONG)
    assert.deepEqual(draft.detailsToVerify, [])
  })

  it("keeps an in-limit X post unchanged and uses default titles", async () => {
    const draft = await finalizeCancellationDraft(
      { ...base, postTitle: "", message: FITS },
      { channel: "X", isReschedule: true },
      async () => {
        throw new Error("should not be called")
      }
    )
    assert.equal(draft.message, FITS)
    assert.equal(draft.postTitle, "Event Rescheduled")
  })
})
