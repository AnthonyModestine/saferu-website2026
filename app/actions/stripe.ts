'use server'

import type Stripe from 'stripe'
import { assertStripeSafeForEnvironment, stripe } from '../../lib/stripe'
import { PRODUCTS } from '../../lib/products'
import { getAppBaseUrl } from '../../lib/app-url'
import { isSubscriptionProductId, isTokenPackProductId } from '../../lib/checkout-plan'
import {
  buildPackCancelPath,
  buildPackSuccessPath,
  sanitizeCheckoutMode,
  sanitizeReturnPath,
} from '../../lib/checkout-return'
import {
  assertNoActivePressCenterSubscription,
  getOrCreateStripeCustomerForMember,
  requireVerifiedCheckoutMember,
} from '../../lib/stripe-checkout-member'
import { assertTokenPackPurchaseAllowed } from '../../lib/token-pack-eligibility'

/**
 * Newer Stripe test sandboxes enable Managed Payments by default, which requires
 * eligible product tax codes on every line item. SaferU Checkout remains
 * merchant-of-record on the agency Stripe account, so disable per session.
 */
const DISABLE_MANAGED_PAYMENTS = { managed_payments: { enabled: false } }

async function buildCheckoutParams(
  productId: string,
  opts?: { requiredTokens?: number | null }
): Promise<{
  product: (typeof PRODUCTS)[number]
  member: Awaited<ReturnType<typeof requireVerifiedCheckoutMember>>
  customer: Stripe.Customer
  common: Partial<Stripe.Checkout.SessionCreateParams>
}> {
  if (!stripe) {
    throw new Error("Stripe is not configured. Set STRIPE_SECRET_KEY.")
  }
  assertStripeSafeForEnvironment()

  const product = PRODUCTS.find((p) => p.id === productId)
  if (!product) {
    throw new Error(`Product with id "${productId}" not found`)
  }

  const member = await requireVerifiedCheckoutMember()
  const customer = await getOrCreateStripeCustomerForMember(member)

  if (isSubscriptionProductId(productId)) {
    await assertNoActivePressCenterSubscription(customer.id)
  }

  // Paid subscribers only; remaining === 0 or remaining < requiredTokens for the action.
  if (isTokenPackProductId(productId)) {
    await assertTokenPackPurchaseAllowed(member.email, opts?.requiredTokens)
  }

  const common: Partial<Stripe.Checkout.SessionCreateParams> = {
    customer: customer.id,
    client_reference_id: member.memberId,
    line_items: [
      {
        price_data: {
          currency: 'usd',
          product_data: {
            name: product.name,
            description: product.description,
          },
          unit_amount: product.priceInCents,
          recurring: product.interval
            ? {
                interval: product.interval,
              }
            : undefined,
        },
        quantity: 1,
      },
    ],
    mode: product.interval ? 'subscription' : 'payment',
    metadata: {
      memberId: member.memberId,
      memberEmail: member.email,
      productId,
    },
    ...(product.interval
      ? {
          subscription_data: {
            metadata: {
              memberId: member.memberId,
              memberEmail: member.email,
              productId,
            },
          },
        }
      : {}),
    ...DISABLE_MANAGED_PAYMENTS,
  }

  return { product, member, customer, common }
}

export async function startCheckoutSession(
  productId: string,
  opts?: { requiredTokens?: number | null }
) {
  const { common } = await buildCheckoutParams(productId, opts)

  const checkoutSession = await stripe!.checkout.sessions.create({
    ...common,
    ui_mode: 'embedded',
    redirect_on_completion: 'never',
  } as Stripe.Checkout.SessionCreateParams)

  return checkoutSession.client_secret
}

export type HostedCheckoutOptions = {
  /** Token packs only: Press Center path to return to after payment. */
  successPath?: string
  /** Token packs only: Press Center path to return to if checkout is cancelled. */
  cancelPath?: string
  /** "tab" = Stripe opened in a separate tab (origin tab keeps drafts). Default "page". */
  mode?: "tab" | "page"
  /**
   * Tokens required for the AI action that triggered purchase.
   * Required when remaining > 0 (insufficient-for-action). Optional when remaining === 0.
   */
  requiredTokens?: number | null
}

export async function startHostedCheckoutSession(
  productId: string,
  opts?: HostedCheckoutOptions
) {
  const { common } = await buildCheckoutParams(productId, {
    requiredTokens: opts?.requiredTokens,
  })
  const appUrl = getAppBaseUrl()

  // Subscription checkout (and any call without opts) keeps the original redirect URLs.
  let successUrl = `${appUrl}/pio-tool/checkout-success?session_id={CHECKOUT_SESSION_ID}`
  let cancelUrl = `${appUrl}/pricing`

  if (opts && isTokenPackProductId(productId)) {
    const mode = sanitizeCheckoutMode(opts.mode)
    const successReturn = sanitizeReturnPath(opts.successPath)
    const cancelReturn = sanitizeReturnPath(opts.cancelPath, successReturn)
    successUrl = `${appUrl}${buildPackSuccessPath({ returnPath: successReturn, mode })}`
    cancelUrl = `${appUrl}${buildPackCancelPath({ returnPath: cancelReturn, mode })}`
  }

  const checkoutSession = await stripe!.checkout.sessions.create({
    ...common,
    success_url: successUrl,
    cancel_url: cancelUrl,
  } as Stripe.Checkout.SessionCreateParams)

  return checkoutSession.url
}

// Do not export a portal helper that accepts customerId from the client.
// Portal URLs are created only via /api/account/portal (session email → Stripe customer).
