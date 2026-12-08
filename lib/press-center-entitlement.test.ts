import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type Stripe from "stripe"
import { isQualifyingPressCenterSubscription } from "./press-center-entitlement"

function sub(partial: {
  metadata?: Record<string, string>
  items?: Array<{
    unit_amount: number | null
    interval?: "month" | "year" | "week" | "day"
    type?: "recurring" | "one_time"
  }>
}): Pick<Stripe.Subscription, "metadata" | "items"> {
  return {
    metadata: partial.metadata ?? {},
    items: {
      object: "list",
      data: (partial.items ?? []).map((it, i) => ({
        id: `si_${i}`,
        object: "subscription_item",
        price: {
          id: `price_${i}`,
          object: "price",
          type: it.type ?? "recurring",
          unit_amount: it.unit_amount,
          recurring:
            (it.type ?? "recurring") === "recurring" && it.interval
              ? { interval: it.interval, interval_count: 1 }
              : null,
        },
      })),
      has_more: false,
      url: "",
    } as Stripe.Subscription["items"],
  }
}

describe("isQualifyingPressCenterSubscription", () => {
  it("accepts metadata productId for monthly and annual", () => {
    assert.equal(
      isQualifyingPressCenterSubscription(
        sub({ metadata: { productId: "pio-tool-monthly" } })
      ),
      true
    )
    assert.equal(
      isQualifyingPressCenterSubscription(
        sub({ metadata: { productId: "pio-tool-annual" } })
      ),
      true
    )
  })

  it("rejects unknown or empty metadata without a matching price", () => {
    assert.equal(
      isQualifyingPressCenterSubscription(sub({ metadata: { productId: "other-plan" } })),
      false
    )
    assert.equal(isQualifyingPressCenterSubscription(sub({ metadata: {} })), false)
    assert.equal(
      isQualifyingPressCenterSubscription(
        sub({ metadata: { productId: "generations-12" } })
      ),
      false
    )
  })

  it("accepts $99/month and $999/year by amount+interval (no metadata)", () => {
    assert.equal(
      isQualifyingPressCenterSubscription(
        sub({ items: [{ unit_amount: 9900, interval: "month" }] })
      ),
      true
    )
    assert.equal(
      isQualifyingPressCenterSubscription(
        sub({ items: [{ unit_amount: 99900, interval: "year" }] })
      ),
      true
    )
  })

  it("rejects legacy $30/month and other amounts", () => {
    assert.equal(
      isQualifyingPressCenterSubscription(
        sub({ items: [{ unit_amount: 3000, interval: "month" }] })
      ),
      false
    )
    assert.equal(
      isQualifyingPressCenterSubscription(
        sub({ items: [{ unit_amount: 9900, interval: "year" }] })
      ),
      false
    )
    assert.equal(
      isQualifyingPressCenterSubscription(
        sub({ items: [{ unit_amount: 1000, interval: "month" }] })
      ),
      false
    )
  })

  it("metadata wins even when line amount would not match", () => {
    assert.equal(
      isQualifyingPressCenterSubscription(
        sub({
          metadata: { productId: "pio-tool-monthly" },
          items: [{ unit_amount: 3000, interval: "month" }],
        })
      ),
      true
    )
  })

  it("couponed volunteer renewals keep entitlement via metadata.productId at $49.50", () => {
    assert.equal(
      isQualifyingPressCenterSubscription(
        sub({
          metadata: { productId: "pio-tool-monthly" },
          items: [{ unit_amount: 4950, interval: "month" }],
        })
      ),
      true
    )
    assert.equal(
      isQualifyingPressCenterSubscription(
        sub({
          metadata: { productId: "pio-tool-annual" },
          items: [{ unit_amount: 49950, interval: "year" }],
        })
      ),
      true
    )
  })

  it("accepts volunteer $49.50/month and $499.50/year by amount when metadata is missing", () => {
    assert.equal(
      isQualifyingPressCenterSubscription(
        sub({ items: [{ unit_amount: 4950, interval: "month" }] })
      ),
      true
    )
    assert.equal(
      isQualifyingPressCenterSubscription(
        sub({ items: [{ unit_amount: 49950, interval: "year" }] })
      ),
      true
    )
  })

  it("couponed $99 catalog price with metadata still qualifies (invoice total may be $49.50)", () => {
    assert.equal(
      isQualifyingPressCenterSubscription(
        sub({
          metadata: { productId: "pio-tool-monthly" },
          items: [{ unit_amount: 9900, interval: "month" }],
        })
      ),
      true
    )
  })
})
