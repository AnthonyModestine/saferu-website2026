/** How a department should sound when it posts a campaign graphic. */

export function agencyVoiceName(audience: string | null | undefined): string {
  switch (audience) {
    case "police":
      return "a local police department"
    case "fire":
      return "a local fire department"
    case "emergency_management":
      return "a local emergency management office"
    default:
      return "a local public safety agency"
  }
}

export function articleGoalLines(campaign: {
  title: string
  summary?: string | null
  whyThisWeek?: string | null
  agencyAudience?: string | null
}): string {
  return [
    `Article: ${campaign.title}`,
    campaign.summary?.trim() ? `Goal of this article: ${campaign.summary.trim()}` : "",
    campaign.whyThisWeek?.trim() ? `Why this matters now: ${campaign.whyThisWeek.trim()}` : "",
    `Who is posting: ${agencyVoiceName(campaign.agencyAudience)}`,
  ]
    .filter(Boolean)
    .join("\n")
}

export function agencyCopyRules(audience: string | null | undefined): string {
  const who = agencyVoiceName(audience)
  return `Write as ${who} posting on their own page. A reader should believe someone at that department wrote it.
Vary the writing style and the layout of the words. You choose how much goes on the graphic. One line or a couple of tips is enough, and a resident should get it in a couple of seconds. Do not overload it, and do not open two posts the same way.
The headline and the words on the graphic must serve the goal of this article. A holiday article needs a holiday message, not a generic tip that leaves the occasion out. Do not add a different lesson.
The social message is what that department pastes under the picture. Sound spoken and specific, not like a press release or a template. No stock openings such as "We encourage everyone" or "This holiday season". No SaferU promotion, no hashtags, and no invented facts.`
}
