import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  DEFAULT_CHECKOUT_RETURN_PATH,
  buildPackCancelPath,
  buildPackSuccessPath,
  resolveCheckoutReturn,
  sanitizeCheckoutMode,
  sanitizeReturnPath,
} from "./checkout-return"

describe("sanitizeReturnPath", () => {
  it("accepts Press Center paths including query strings", () => {
    assert.equal(sanitizeReturnPath("/pio-tool"), "/pio-tool")
    assert.equal(sanitizeReturnPath("/pio-tool/graphics/safety-tip"), "/pio-tool/graphics/safety-tip")
    assert.equal(
      sanitizeReturnPath("/pio-tool/events/abc/generate?key=t-7"),
      "/pio-tool/events/abc/generate?key=t-7"
    )
  })

  it("rejects open-redirect and non-Press-Center targets", () => {
    for (const bad of [
      "https://evil.example/pio-tool",
      "//evil.example",
      "/\\evil.example",
      "javascript:alert(1)",
      "/admin",
      "/pio-toolkit",
      "pio-tool",
      "",
      "/pio-tool/\u0000x",
    ]) {
      assert.equal(sanitizeReturnPath(bad), DEFAULT_CHECKOUT_RETURN_PATH, `should reject ${JSON.stringify(bad)}`)
    }
    assert.equal(sanitizeReturnPath(undefined), DEFAULT_CHECKOUT_RETURN_PATH)
    assert.equal(sanitizeReturnPath(42), DEFAULT_CHECKOUT_RETURN_PATH)
  })

  it("never loops back into checkout-success", () => {
    assert.equal(
      sanitizeReturnPath("/pio-tool/checkout-success?session_id=x"),
      DEFAULT_CHECKOUT_RETURN_PATH
    )
  })

  it("supports a custom fallback", () => {
    assert.equal(sanitizeReturnPath("/nope", ""), "")
  })
})

describe("pack checkout URLs", () => {
  it("keeps Stripe's session placeholder un-encoded and encodes the return path", () => {
    const p = buildPackSuccessPath({ returnPath: "/pio-tool/events/a/generate?key=t-7", mode: "tab" })
    assert.ok(p.includes("session_id={CHECKOUT_SESSION_ID}"))
    assert.ok(p.includes("kind=pack"))
    assert.ok(p.includes("mode=tab"))
    assert.ok(p.includes("return=%2Fpio-tool%2Fevents%2Fa%2Fgenerate%3Fkey%3Dt-7"))
  })

  it("cancel path returns through checkout-success with cancelled=1", () => {
    const p = buildPackCancelPath({ returnPath: "/pio-tool/new", mode: "page" })
    assert.ok(p.startsWith("/pio-tool/checkout-success?cancelled=1"))
    assert.ok(p.includes("return=%2Fpio-tool%2Fnew"))
    assert.ok(!p.includes("CHECKOUT_SESSION_ID"))
  })

  it("normalizes mode", () => {
    assert.equal(sanitizeCheckoutMode("tab"), "tab")
    assert.equal(sanitizeCheckoutMode("anything"), "page")
    assert.equal(sanitizeCheckoutMode(undefined), "page")
  })
})

describe("resolveCheckoutReturn", () => {
  it("prefers the query param, then storage, then the hub", () => {
    assert.equal(resolveCheckoutReturn("/pio-tool/new", "/pio-tool/events"), "/pio-tool/new")
    assert.equal(resolveCheckoutReturn(null, "/pio-tool/events"), "/pio-tool/events")
    assert.equal(resolveCheckoutReturn("https://evil.example", "/pio-tool/events"), "/pio-tool/events")
    assert.equal(resolveCheckoutReturn(null, null), "/pio-tool")
  })
})
