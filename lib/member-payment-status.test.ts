import assert from "node:assert/strict"
import test from "node:test"
import { derivePaymentStatus, preferSubscriptionStatus } from "./member-payment-status-rules"

test("a current trial is not counted as a past payment", () => {
  assert.equal(
    derivePaymentStatus({
      subscriptionStatus: "trialing",
      hasSuccessfulCharge: false,
      hasAnySubscription: true,
    }),
    "trial"
  )
})

test("an active subscription stays ahead of a trial on the same customer", () => {
  assert.equal(preferSubscriptionStatus("trialing", "active"), "active")
  assert.equal(preferSubscriptionStatus("canceled", "trialing"), "trialing")
})
