/**
 * Stripe webhook handler.
 * Verifies the signature using STRIPE_WEBHOOK_SECRET.
 * Token pack credits are idempotent via stripe_processed_events (Neon) or a local file store.
 */

import { NextResponse } from "next/server"
import { stripe } from "@/lib/stripe"
import type Stripe from "stripe"
import { addTokenPack } from "@/lib/pio-generations"
import { productTokenAmount } from "@/lib/products"
import { claimStripeEvent, releaseStripeEventClaim } from "@/lib/stripe-webhook-idempotency"

export async function POST(request: Request) {
  if (!stripe) {
    return NextResponse.json({ error: "Stripe not configured" }, { status: 500 })
  }

  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET
  if (!webhookSecret) {
    console.error("STRIPE_WEBHOOK_SECRET is not set")
    return NextResponse.json({ error: "Webhook secret not configured" }, { status: 500 })
  }

  const body = await request.text()
  const signature = request.headers.get("stripe-signature")

  if (!signature) {
    return NextResponse.json({ error: "Missing stripe-signature header" }, { status: 400 })
  }

  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(body, signature, webhookSecret)
  } catch (err) {
    console.error("Webhook signature verification failed:", err)
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 })
  }

  const claimed = await claimStripeEvent(event.id, event.type)
  if (!claimed) {
    // Already processed successfully — acknowledge without re-applying side effects
    return NextResponse.json({ received: true, duplicate: true })
  }

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object as Stripe.Checkout.Session
        // Stripe Checkout never marks email ownership — verification is Resend-token only.
        // async_payment_succeeded covers delayed methods (e.g. Cash App) after completed fires unpaid.
        if (session.mode === "payment" && session.payment_status === "paid") {
          const email = (
            session.metadata?.memberEmail ||
            session.customer_email ||
            session.customer_details?.email ||
            ""
          )
            .trim()
            .toLowerCase()
          const productId = session.metadata?.productId?.trim() || ""
          const tokens = productTokenAmount(productId)
          if (email && tokens > 0) {
            await addTokenPack(email, tokens, {
              source: "stripe_pack",
              description: "Stripe token pack purchase",
            })
            console.log(`Credited ${tokens} AI tokens to ${email} from ${productId}`)
          } else {
            console.warn(
              `${event.type} missing credit info: email=${email || "(none)"} productId=${productId || "(none)"}`
            )
          }
        }
        break
      }

      case "customer.subscription.created":
      case "customer.subscription.updated": {
        const subscription = event.data.object as Stripe.Subscription
        console.log(`Subscription ${event.type}: ${subscription.id} status=${subscription.status}`)
        // Keep Stripe customer metadata linked to SaferU member when Checkout provided it.
        const memberId = subscription.metadata?.memberId?.trim()
        const memberEmail = subscription.metadata?.memberEmail?.trim().toLowerCase()
        const customerId =
          typeof subscription.customer === "string"
            ? subscription.customer
            : subscription.customer?.id
        if (memberId && customerId) {
          try {
            await stripe.customers.update(customerId, {
              metadata: {
                memberId,
                ...(memberEmail ? { saferu_member_email: memberEmail } : {}),
              },
            })
          } catch (metaErr) {
            console.warn("Could not stamp customer memberId metadata:", metaErr)
          }
        }
        break
      }

      case "customer.subscription.deleted": {
        const subscription = event.data.object as Stripe.Subscription
        console.log(`Subscription cancelled: ${subscription.id}`)
        break
      }

      case "invoice.payment_succeeded": {
        const invoice = event.data.object as Stripe.Invoice
        console.log(`Payment succeeded: invoice ${invoice.id}`)
        break
      }

      case "invoice.payment_failed": {
        const invoice = event.data.object as Stripe.Invoice
        console.warn(`Payment failed: invoice ${invoice.id} — customer may lose access`)
        break
      }

      default:
        break
    }

    return NextResponse.json({ received: true })
  } catch (err) {
    // Allow Stripe to retry; release claim so the next delivery can process
    await releaseStripeEventClaim(event.id)
    console.error("Webhook handler error:", err)
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 })
  }
}
