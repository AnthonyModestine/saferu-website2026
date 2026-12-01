import type { WeeklyCampaign, WeeklyCampaignPost } from "@/lib/weekly-campaigns/types"

/**
 * Publish branding / readiness rules for Weekly Campaigns → What's New.
 *
 * NEW PATH (campaign adapter after AI-embedded / branding flags):
 * A post is on the new path when it has `unbrandedImageUrl` set OR
 * `logoComposited` is explicitly true/false. If ANY post in the campaign is
 * on the new path, EVERY post must have `logoComposited === true` and a ready
 * `imageUrl` before publish. Prefer logoSource === "ai_reference"; last-resort
 * programmatic overlay is allowed but flagged in admin UI.
 *
 * LEGACY PATH (pre-upgrade batches):
 * Posts that only have `imageUrl` (AI-drawn logo era) with no `unbrandedImageUrl`
 * and no explicit `logoComposited` flag remain publishable. This keeps older
 * open batches from being stuck; new renders always set the new fields.
 */
export function postUsedNewBrandingPath(post: WeeklyCampaignPost): boolean {
  return (
    post.logoComposited === true ||
    post.logoComposited === false ||
    Boolean(post.unbrandedImageUrl)
  )
}

export function campaignPublishGateError(campaign: WeeklyCampaign): string | null {
  if (campaign.posts.length < 1) {
    return "Campaign needs at least one post to publish"
  }

  const missing = campaign.posts.filter((p) => p.status !== "ready" || !p.imageUrl)
  if (missing.length > 0) {
    return "Every post needs a ready graphic before publishing"
  }

  const usedNewBrandingPath = campaign.posts.some(postUsedNewBrandingPath)
  if (usedNewBrandingPath) {
    const missingBrand = campaign.posts.filter((p) => p.logoComposited !== true || !p.imageUrl)
    if (missingBrand.length > 0) {
      return "SaferU logo branding is missing on one or more graphics. Re-generate or re-apply logo placement before publishing."
    }
  }

  const stale = campaign.posts.filter((p) => p.graphicStale)
  if (stale.length > 0) {
    return "Some posts have pending copy/visual edits. Re-generate those graphics before publishing."
  }

  return null
}
