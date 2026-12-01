import type { WeeklyCampaign } from "@/lib/weekly-campaigns/types"

export const REDO_IMAGE_NOTE =
  "Create a different design for this same headline and safety message. Do not copy the previous composition. Keep the type large enough to read on a phone, show the safety action, and keep the official SaferU logo."

/** Queue fresh graphics without erasing the picture the editor can still see. */
export function markCampaignPostsForRedo(
  campaign: WeeklyCampaign,
  opts?: { skipPostId?: string }
): number {
  let queued = 0
  for (const post of campaign.posts) {
    if (opts?.skipPostId && post.id === opts.skipPostId && post.status === "rendering") continue
    post.status = "planned"
    post.renderAttempts = 0
    post.error = undefined
    post.failureReason = undefined
    post.revisionInstructions = REDO_IMAGE_NOTE
    queued += 1
  }
  if (queued > 0 && campaign.status === "ready") campaign.status = "pending_graphics"
  return queued
}
