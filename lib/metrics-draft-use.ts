/**
 * Share of Press Center drafts an agency actually kept.
 * A draft counts once, even if it was copied more than once.
 */

const KEPT_ACTIONS = new Set([
  "press_release_copied",
  "press_release_downloaded",
  "facebook_copied",
  "spanish_copied",
  "x_copied",
  "talking_points_downloaded",
  "video_request_copied",
  "video_request_downloaded",
])

export type DraftUseSession = {
  id: string
  agencyId: string
  generationType: string
}

export type DraftUseAction = {
  generationSessionId: string
  actionType: string
}

export type DraftUseSummary = {
  kept: number
  total: number
  percent: number | null
  repeatAgencies: number
  agenciesWithBothTools: number
}

export function summarizeDraftUse(
  sessions: DraftUseSession[],
  actions: DraftUseAction[]
): DraftUseSummary {
  const sessionIds = new Set(sessions.map((session) => session.id))
  const kept = new Set<string>()
  for (const action of actions) {
    if (sessionIds.has(action.generationSessionId) && KEPT_ACTIONS.has(action.actionType)) {
      kept.add(action.generationSessionId)
    }
  }

  const byAgency = new Map<string, { count: number; press: boolean; video: boolean }>()
  for (const session of sessions) {
    const row = byAgency.get(session.agencyId) ?? { count: 0, press: false, video: false }
    row.count += 1
    if (session.generationType === "new_press_release") row.press = true
    if (session.generationType === "video_request") row.video = true
    byAgency.set(session.agencyId, row)
  }

  let repeatAgencies = 0
  let agenciesWithBothTools = 0
  for (const row of byAgency.values()) {
    if (row.count >= 2) repeatAgencies += 1
    if (row.press && row.video) agenciesWithBothTools += 1
  }

  const total = sessions.length
  return {
    kept: kept.size,
    total,
    percent: total > 0 ? Math.round((kept.size / total) * 100) : null,
    repeatAgencies,
    agenciesWithBothTools,
  }
}
