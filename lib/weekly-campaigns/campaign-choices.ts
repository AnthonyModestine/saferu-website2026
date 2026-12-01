/** Articles the editor can still choose on This week. */
export const CAMPAIGN_CHOICES = 3

export function isChoosableCampaign(status: string): boolean {
  return status === "planning" || status === "pending_graphics" || status === "ready"
}

export function choosableShortfall(statuses: readonly string[]): number {
  const count = statuses.filter(isChoosableCampaign).length
  return Math.max(0, CAMPAIGN_CHOICES - count)
}
