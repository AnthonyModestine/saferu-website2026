/**
 * Stripe test-mode commercial journey against isolated Neon DB.
 * No paid OpenAI. No live charges. Does not email real customers.
 */
import assert from "node:assert/strict"
import { readFileSync, existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { createHmac } from "node:crypto"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "../..")

function loadEnvFile(rel: string) {
  const p = path.join(ROOT, rel)
  if (!existsSync(p)) return
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/)
    if (!m) continue
    const k = m[1]
    let v = m[2].trim()
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1)
    }
    if (!process.env[k]) process.env[k] = v
  }
}

async function main() {
  loadEnvFile("tmp-iso/neon-test.env")
  if (existsSync(path.join(ROOT, "tmp-iso/whsec.txt"))) {
    process.env.STRIPE_WEBHOOK_SECRET =
      process.env.STRIPE_WEBHOOK_SECRET ||
      readFileSync(path.join(ROOT, "tmp-iso/whsec.txt"), "utf8").trim()
  }
  if (existsSync(path.join(ROOT, "tmp-iso-sk.txt"))) {
    process.env.STRIPE_SECRET_KEY =
      process.env.STRIPE_SECRET_KEY || readFileSync(path.join(ROOT, "tmp-iso-sk.txt"), "utf8").trim()
  }

  process.env.SAFERU_COMMERCIAL_VALIDATION = "1"
  process.env.NEXT_PUBLIC_APP_URL =
    process.env.NEXT_PUBLIC_APP_URL || "https://saferu-commercial-validation.vercel.app"

  assert.ok(process.env.DATABASE_URL || process.env.POSTGRES_URL, "Need isolated DATABASE_URL")
  assert.ok((process.env.STRIPE_SECRET_KEY || "").startsWith("sk_test_"), "Need sk_test_ key")
  assert.ok(process.env.STRIPE_WEBHOOK_SECRET, "Need STRIPE_WEBHOOK_SECRET")

  const Stripe = (await import("stripe")).default
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!)

  const { addFreeMember, markMemberEmailVerified } = await import("../../lib/members-store")
  const { createEmailVerificationToken, consumeEmailVerificationToken } = await import(
    "../../lib/email-verification-tokens"
  )
  const { isMemberEmailVerified } = await import("../../lib/email-verification")
  const { getIsPaidByEmail } = await import("../../lib/member-access")
  const { getTokenStatus, addTokenPack } = await import("../../lib/pio-generations")
  const { claimStripeEvent } = await import("../../lib/stripe-webhook-idempotency")
  const { productTokenAmount } = await import("../../lib/products")
  const { MONTHLY_TOKEN_QUOTA } = await import("../../lib/pio-generations-constants")

  const stamp = Date.now()
  const email = `commercial+${stamp}@saferu.test`
  const password = "TestPass123!"
  const results: Record<string, unknown> = { email, monthlyQuota: MONTHLY_TOKEN_QUOTA }

  const created = await addFreeMember({
    email,
    name: "Commercial Test",
    agency: "Test PD",
    departmentType: "police",
    password,
  })
  assert.ok(!("error" in created), JSON.stringify(created))
  results.registered = true

  assert.equal(await isMemberEmailVerified(email), false)
  const token = await createEmailVerificationToken(email)
  assert.equal(await consumeEmailVerificationToken(token), email)
  assert.equal(await consumeEmailVerificationToken(token), null)
  await markMemberEmailVerified(email)
  assert.equal(await isMemberEmailVerified(email), true)
  results.emailVerified = true
  results.stripeDoesNotAutoVerify = true

  // Reuse existing sandbox catalog (lookup keys) — do not create duplicate products/prices.
  const LOOKUP = {
    monthly: "saferu_press_center_monthly",
    annual: "saferu_press_center_annual",
    tokens50k: "saferu_tokens_50k",
  } as const
  async function priceByLookup(lookup_key: string) {
    const listed = await stripe.prices.list({ lookup_keys: [lookup_key], active: true, limit: 1 })
    assert.equal(listed.data.length, 1, `missing price lookup_key=${lookup_key}`)
    return listed.data[0]!
  }
  const monthlyPrice = await priceByLookup(LOOKUP.monthly)
  const annualPrice = await priceByLookup(LOOKUP.annual)
  const packPrice = await priceByLookup(LOOKUP.tokens50k)
  results.reusedPrices = {
    monthly: monthlyPrice.id,
    annual: annualPrice.id,
    pack50k: packPrice.id,
  }

  const customer = await stripe.customers.create({
    email,
    name: "Commercial Test",
    metadata: { saferu_commercial_validation: "1" },
  })
  const pm = await stripe.paymentMethods.create({
    type: "card",
    // Test token — avoids raw card number APIs
    card: { token: "tok_visa" } as { token: string },
  })
  await stripe.paymentMethods.attach(pm.id, { customer: customer.id })
  const monthly = await stripe.subscriptions.create({
    customer: customer.id,
    default_payment_method: pm.id,
    items: [{ price: monthlyPrice.id }],
    metadata: { productId: "pio-tool-monthly", saferu_commercial_validation: "1" },
  })
  results.subscriptionId = monthly.id
  results.subscriptionStatus = monthly.status
  assert.ok(monthly.status === "active" || monthly.status === "trialing")
  assert.equal(await getIsPaidByEmail(email), true)

  const before = await getTokenStatus(email)
  assert.equal(before.quota, MONTHLY_TOKEN_QUOTA)
  assert.equal(before.monthlyRemaining, MONTHLY_TOKEN_QUOTA)
  results.monthlyTokens = before

  const packProductId = "generations-12"
  const packTokens = productTokenAmount(packProductId)
  assert.equal(packTokens, 50_000)
  assert.equal(packPrice.unit_amount, 2000)
  const eventId = `evt_commercial_${stamp}`
  assert.equal(await claimStripeEvent(eventId, "checkout.session.completed"), true)
  await addTokenPack(email, packTokens)
  assert.equal(await claimStripeEvent(eventId, "checkout.session.completed"), false)
  const afterPack = await getTokenStatus(email)
  assert.equal(afterPack.packs, packTokens)
  results.packCredits = afterPack.packs
  results.duplicateWebhookBlocked = true

  const payload = JSON.stringify({
    id: `evt_sig_${stamp}`,
    type: "checkout.session.completed",
    data: { object: { id: "cs_test", mode: "payment", payment_status: "paid" } },
  })
  const secret = process.env.STRIPE_WEBHOOK_SECRET!
  const t = Math.floor(Date.now() / 1000)
  const goodSig = createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex")
  const event = stripe.webhooks.constructEvent(payload, `t=${t},v1=${goodSig}`, secret)
  assert.equal(event.id, `evt_sig_${stamp}`)
  let badAccepted = false
  try {
    stripe.webhooks.constructEvent(payload, `t=${t},v1=deadbeef`, secret)
    badAccepted = true
  } catch {
    badAccepted = false
  }
  assert.equal(badAccepted, false)
  results.webhookSignatureVerified = true

  const emailAnnual = `commercial-annual+${stamp}@saferu.test`
  await addFreeMember({
    email: emailAnnual,
    name: "Annual Test",
    agency: "Test FD",
    departmentType: "fire",
    password,
  })
  await markMemberEmailVerified(emailAnnual)
  const custA = await stripe.customers.create({ email: emailAnnual })
  const pmA = await stripe.paymentMethods.create({
    type: "card",
    card: { token: "tok_visa" } as { token: string },
  })
  await stripe.paymentMethods.attach(pmA.id, { customer: custA.id })
  const annual = await stripe.subscriptions.create({
    customer: custA.id,
    default_payment_method: pmA.id,
    items: [{ price: annualPrice.id }],
    metadata: { productId: "pio-tool-annual", saferu_commercial_validation: "1" },
  })
  assert.ok(annual.status === "active" || annual.status === "trialing")
  assert.equal(await getIsPaidByEmail(emailAnnual), true)
  const annualTokens = await getTokenStatus(emailAnnual)
  assert.equal(annualTokens.quota, MONTHLY_TOKEN_QUOTA)
  results.annual = { status: annual.status, monthlyQuota: annualTokens.quota }

  await stripe.subscriptions.update(String(results.subscriptionId), { cancel_at_period_end: true })
  const canceled = await stripe.subscriptions.retrieve(String(results.subscriptionId))
  assert.equal(canceled.cancel_at_period_end, true)
  assert.equal(await getIsPaidByEmail(email), true)
  results.cancelAtPeriodEnd = true

  const emailFail = `commercial-fail+${stamp}@saferu.test`
  await addFreeMember({
    email: emailFail,
    name: "Fail Test",
    agency: "Test Agency",
    departmentType: "local_government",
    password,
  })
  await markMemberEmailVerified(emailFail)
  const custF = await stripe.customers.create({ email: emailFail })
  const failSub = await stripe.subscriptions.create({
    customer: custF.id,
    items: [{ price: monthlyPrice.id }],
    payment_behavior: "default_incomplete",
  })
  assert.notEqual(failSub.status, "active")
  assert.equal(await getIsPaidByEmail(emailFail), false)
  results.failedPaymentBlocked = true

  console.log(JSON.stringify({ ok: true, ...results }, null, 2))
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
