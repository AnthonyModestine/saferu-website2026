/**
 * Billing guards for Press Center generators other than generate-all.
 *
 * Policy (same as `multiOutputHasUsableContent` for generate-all): tokens are settled
 * (charged) ONLY when the customer receives a usable draft. Empty / withheld /
 * human-review-only results must call `abandonAiTokens` instead.
 *
 * Pure helpers — no server-only imports — so they are unit-testable.
 */

import { assistanceRequestIsSubstantive } from "./community-request-ai"
import type { MultiOutputResult } from "./multi-output-ai"

type EventCampaignLike = {
  status: "approved" | "needs_human_review"
  posts: Array<{ message?: string | null }>
}

/**
 * Video / community request: usable only when the text is substantive — a bare
 * "For emergencies, call 911" and/or tip-line label is NOT a deliverable.
 */
export function communityRequestHasUsableContent(
  data: Pick<MultiOutputResult, "communityRequest">
): boolean {
  return assistanceRequestIsSubstantive(data.communityRequest)
}

/**
 * Event campaign: usable only when status is approved AND at least one post has a
 * non-empty message. `needs_human_review` returns posts: [] and must not be charged.
 */
export function eventCampaignHasUsableContent(data: EventCampaignLike): boolean {
  return (
    data.status === "approved" &&
    Array.isArray(data.posts) &&
    data.posts.some((post) => String(post?.message ?? "").trim().length > 0)
  )
}

/** Single-post generators (cancellation / reschedule notice). */
export function singlePostHasUsableContent(data: { message?: string | null }): boolean {
  return Boolean(String(data?.message ?? "").trim())
}

/** Translation / customize output (plain text). */
export function textHasUsableContent(text: string | null | undefined): boolean {
  return Boolean(String(text ?? "").trim())
}

/** Holiday batch: usable when at least one holiday has a non-empty message. */
export function holidayMessagesHaveUsableContent(
  messages: Record<string, string> | null | undefined
): boolean {
  return Object.values(messages ?? {}).some((text) => Boolean(String(text ?? "").trim()))
}

/**
 * Customer-safe explanation when a generator returned no usable draft.
 * Never mentions tokens or internals; always states that nothing was charged.
 */
export function noUsableDraftMessage(reasons: Array<string | null | undefined>): string {
  const detail = reasons
    .map((r) => String(r ?? "").trim())
    .filter(Boolean)
    .slice(0, 3)
    .join(" ")
  const base =
    "We could not produce a draft that is safe to use from the details provided, so you were not charged."
  return detail ? `${base} ${detail}` : `${base} Please review your details and try again.`
}
