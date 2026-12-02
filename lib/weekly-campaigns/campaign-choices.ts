/** Articles the editor can still choose on This week. */
export const CAMPAIGN_CHOICES = 3

export function isChoosableCampaign(status: string): boolean {
  return status === "planning" || status === "pending_graphics" || status === "ready"
}

/** A published article still occupies its place on This week until Monday. */
export function weekSlotFilled(status: string): boolean {
  return isChoosableCampaign(status) || status === "approved"
}

export function choosableShortfall(statuses: readonly string[]): number {
  const count = statuses.filter(isChoosableCampaign).length
  return Math.max(0, CAMPAIGN_CHOICES - count)
}

/** How many new articles are needed. Published articles count. Saved and deleted ones do not. */
export function weekSlotShortfall(statuses: readonly string[]): number {
  const count = statuses.filter(weekSlotFilled).length
  return Math.max(0, CAMPAIGN_CHOICES - count)
}
