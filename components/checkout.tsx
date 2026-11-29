'use client'

import { useCallback } from 'react'
import {
  EmbeddedCheckout,
  EmbeddedCheckoutProvider,
} from '@stripe/react-stripe-js'
import { loadStripe } from '@stripe/stripe-js'

import { startCheckoutSession } from '../app/actions/stripe'

const stripePromise = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
  ? loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY)
  : null

export function Checkout({ productId }: { productId: string }) {
  const fetchClientSecret = useCallback(async () => {
    try {
      const secret = await startCheckoutSession(productId)
      if (!secret) throw new Error("Checkout could not be started. Please sign in and try again.")
      return secret
    } catch (err) {
      const message = err instanceof Error ? err.message : "Checkout could not be started."
      throw new Error(message)
    }
  }, [productId])

  if (!stripePromise) {
    return (
      <p className="text-sm text-destructive">
        Stripe is not configured for this environment.
      </p>
    )
  }

  return (
    <div id="checkout">
      <EmbeddedCheckoutProvider
        stripe={stripePromise}
        options={{ fetchClientSecret }}
      >
        <EmbeddedCheckout />
      </EmbeddedCheckoutProvider>
    </div>
  )
}
